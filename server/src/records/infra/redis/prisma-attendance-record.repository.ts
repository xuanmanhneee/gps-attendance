// store/prisma-attendance-record.repository.ts
import { reviewAuditEntry } from '../../../reviews/review-audit-entry';
import { Injectable } from '@nestjs/common';
import { AttendanceRecord as PrismaAttendanceRecord } from '#prisma/generated/client';

import { AuditAction, AuditEntityType } from '@gps-attendance/shared';
import { AttendanceRecord, Correction } from '../../attendance-record.model';
import { IAttendanceRecordRepository } from '../../attendance-record.repository';
import { PrismaService } from '#prisma/prisma.service'; // sửa lại path đúng theo vị trí thật trong project

function correctionLog(
  change: Correction,
  previous: AttendanceRecord['status'],
) {
  return {
    reviewKey: change.key,
    entityType: AuditEntityType.ATTENDANCE_RECORD,
    entityId: `${change.sessionId}:${change.userId}`,
    action: AuditAction.RECORD_CORRECTED,
    actorId: change.actorId,
    createdAt: new Date(change.at),
    reason: change.reason,
    oldValue: { status: previous },
    newValue: { status: change.status },
  };
}

@Injectable()
export class PrismaAttendanceRecordRepository implements IAttendanceRecordRepository {
  constructor(private readonly prisma: PrismaService) {}

  async getRecord(
    sessionId: number,
    userId: number,
  ): Promise<AttendanceRecord | null> {
    const record = await this.prisma.attendanceRecord.findUnique({
      where: { sessionId_userId: { sessionId, userId } },
    });

    return record ? this.toModel(record) : null;
  }

  async findByUser(userId: number): Promise<AttendanceRecord[]> {
    const records = await this.prisma.attendanceRecord.findMany({
      where: { userId },
    });

    return records.map((r) => this.toModel(r));
  }

  async findBySession(sessionId: number): Promise<AttendanceRecord[]> {
    const records = await this.prisma.attendanceRecord.findMany({
      where: { sessionId },
    });

    return records.map((r) => this.toModel(r));
  }

  async saveRoster(sessionId: number, userIds: number[]): Promise<void> {
    // Chỉ chấp nhận lần thử lại với đúng danh sách đã khóa trong Redis.
    const snapshot = JSON.stringify(userIds);
    const saved = await this.prisma.$executeRaw`
      UPDATE attendance_sessions SET roster_user_ids = ${snapshot}::jsonb
      WHERE id = ${sessionId} AND status <> 'cancelled' AND flushed_at IS NULL
        AND (roster_user_ids IS NULL OR roster_user_ids = ${snapshot}::jsonb)
    `;
    if (!saved)
      throw new Error(`Roster session ${sessionId}: không thể chốt danh sách`);
  }

  async bulkUpsert(
    records: AttendanceRecord[],
    sessionId: number,
  ): Promise<'persisted' | 'cancelled'> {
    if (records.some((record) => record.sessionId !== sessionId)) {
      throw new Error('Mỗi lần flush chỉ được ghi một phiên');
    }

    return this.prisma.$transaction(async (tx) => {
      // Hủy có thể đã commit sau khi lấy snapshot Redis. Giữ khóa đến khi ghi xong.
      const [session] = await tx.$queryRaw<
        { status: string; roster: number[] | null; flushed: boolean }[]
      >`
        SELECT status, roster_user_ids AS roster, flushed_at IS NOT NULL AS flushed FROM attendance_sessions WHERE id = ${sessionId} FOR UPDATE
      `;
      if (!session || session.status === 'cancelled') return 'cancelled';

      const { roster, flushed } = session;
      if (!Array.isArray(roster))
        throw new Error(`Flush session ${sessionId}: thiếu roster`);
      // Sau mất phản hồi, cùng số dòng chưa đủ chứng minh đúng từng người.
      const source = flushed
        ? await tx.attendanceRecord.findMany({
            where: { sessionId },
            select: { userId: true },
          })
        : records;
      const ids = new Set(source.map((row) => row.userId));
      if (
        ids.size !== roster.length ||
        source.length !== roster.length ||
        !roster.every((id) => ids.has(id))
      ) {
        throw new Error(
          `Flush session ${sessionId}: ${flushed ? 'DB' : 'buffer'} không khớp roster (${source.length}/${roster.length})`,
        );
      }
      if (flushed) return 'persisted';
      if (records.length) {
        // Một tham số JSON cho cả phiên để không vượt giới hạn tham số khi roster lớn.
        await tx.$executeRaw`
        INSERT INTO attendance_records AS current_record
          (session_id, user_id, status, checked_in_at, latitude, longitude, accuracy, updated_by, updated_at)
        SELECT ${sessionId}, "userId", status, "checkedInAt" AT TIME ZONE 'UTC',
               latitude, longitude, accuracy, "updateBy", "updatedAt" AT TIME ZONE 'UTC'
        FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) AS roster(
          "userId" integer, status "AttendanceStatus", "checkedInAt" timestamptz,
          latitude numeric, longitude numeric, accuracy numeric, "updateBy" integer, "updatedAt" timestamptz
        )
        ON CONFLICT (session_id, user_id) DO UPDATE SET
          status = EXCLUDED.status,
          checked_in_at = EXCLUDED.checked_in_at,
          latitude = COALESCE(EXCLUDED.latitude, current_record.latitude),
          longitude = COALESCE(EXCLUDED.longitude, current_record.longitude),
          accuracy = COALESCE(EXCLUDED.accuracy, current_record.accuracy),
          updated_by = COALESCE(EXCLUDED.updated_by, current_record.updated_by),
          updated_at = EXCLUDED.updated_at
      `;
      }
      await this.saveReviews(records, tx);
      const count = await tx.attendanceRecord.count({
        where: { sessionId },
      });
      if (count !== roster.length)
        throw new Error(`Flush session ${sessionId}: DB không khớp roster`);
      await tx.attendanceSession.update({
        where: { id: sessionId },
        data: { flushedAt: new Date() },
      });
      return 'persisted';
    });
  }

  async correct(change: Correction) {
    const { sessionId, userId, status, actorId } = change;
    return this.prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<
        { status: AttendanceRecord['status'] }[]
      >`
        SELECT r.status FROM attendance_records r JOIN attendance_sessions s ON s.id=r.session_id
        WHERE s.id=${sessionId} AND r.user_id=${userId} AND s.flushed_at IS NOT NULL
        AND s.created_by=${actorId} AND s.status <> 'cancelled' FOR UPDATE OF r`;
      if (!row) return false;
      await tx.attendanceRecord.update({
        where: { sessionId_userId: { sessionId, userId } },
        data: { status, updatedBy: actorId, updatedAt: new Date(change.at) },
      });
      await tx.auditLog.create({ data: correctionLog(change, row.status) });
      return true;
    });
  }

  async saveReviews(
    records: AttendanceRecord[],
    tx: Pick<PrismaService, 'auditLog'> = this.prisma,
  ) {
    const changes = records.flatMap(
      (record) =>
        record.changes?.map((change) =>
          correctionLog(change, change.previous),
        ) ?? [],
    );
    if (changes.length)
      await tx.auditLog.createMany({ data: changes, skipDuplicates: true });
    const decisions = records.flatMap((record) => {
      if (!record.review) return [];
      if (!record.updateBy) throw new Error('Thiếu người duyệt');
      const status = record.reviewed?.status ?? record.status;
      return [
        reviewAuditEntry({
          ...record.review,
          sessionId: record.sessionId,
          userId: record.userId,
          resolverId: record.reviewed?.actorId ?? record.updateBy,
          resolvedAt: record.reviewed
            ? new Date(record.reviewed.at)
            : record.updatedAt,
          previousStatus: 'absent',
          resolvedStatus: status,
          decision: status === 'present' ? 'approve' : 'reject',
        }),
      ];
    });
    if (decisions.length) {
      await tx.auditLog.createMany({ data: decisions, skipDuplicates: true });
    }
  }

  private toModel(record: PrismaAttendanceRecord): AttendanceRecord {
    return {
      sessionId: record.sessionId,
      userId: record.userId,
      status: record.status,
      checkedInAt: record.checkedInAt,
      latitude: record.latitude ? Number(record.latitude) : null,
      longitude: record.longitude ? Number(record.longitude) : null,
      accuracy: record.accuracy ? Number(record.accuracy) : null,
      updateBy: record.updatedBy,
      updatedAt: record.updatedAt,
    };
  }
}
