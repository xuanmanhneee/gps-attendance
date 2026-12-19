import type { SessionScope } from '../../../permissions/policy';
import { visibleSessions } from '../../../permissions/prisma-permission.repository';
import type { AttendancePlace } from '@gps-attendance/shared';
import type { MySessionsDto } from '../../dto/session-query.dto';
import { AttendanceSessionErrorCode } from '@gps-attendance/shared';
import { Injectable, ConflictException } from '@nestjs/common';
import { AttendanceSession as PrismaAttendanceSession } from '#prisma/generated/client'; // chỉnh path đúng theo project

import {
  AttendanceSession,
  CreateSessionRecord,
  UpdateSessionRecord,
} from '../../session.model';
import { ISessionRepository } from '../../session.repository';
import { PrismaService } from '#prisma/prisma.service';

@Injectable()
export class PrismaSessionRepository implements ISessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  noticeState(userId: number) {
    return this.prisma.attendanceNotice.findMany({
      where: {
        userId,
        OR: [
          { session: { closeAt: { gte: new Date(Date.now() - 86400000) } } },
          { session: { status: 'cancelled' }, seen: false },
          {
            session: {
              updatedAt: { gte: new Date(Date.now() - 30 * 86400000) },
            },
          },
          { kind: { in: ['review', 'correction'] }, seen: false },
        ],
      },
    });
  }
  noticeDecisions(userId: number) {
    return this.prisma.$queryRaw<
      { sessionId: number; action: string; id: string }[]
    >`
    SELECT DISTINCT ON (entity_id) split_part(entity_id,':',1)::int AS "sessionId", action, id::text AS id
    FROM audit_logs WHERE entity_type='AttendanceRecord' AND action IN ('REVIEW_RESOLVED','RECORD_CORRECTED')
    AND split_part(entity_id,':',2)=${String(userId)} AND created_at>=now()-interval '30 days'
    ORDER BY entity_id, created_at DESC,audit_logs.id DESC`;
  }
  async saveNotice(
    userId: number,
    sessionId: number,
    version: string,
    kind: string,
    previous?: string,
  ) {
    if (previous)
      await this.prisma.attendanceNotice.updateMany({
        where: { userId, sessionId, version: previous },
        data: { version, kind, seen: false },
      });
    else
      await this.prisma.attendanceNotice.createMany({
        data: [{ userId, sessionId, version, kind }],
        skipDuplicates: true,
      });
  }
  async readNotice(userId: number, sessionId: number, version: string) {
    await this.prisma.attendanceNotice.updateMany({
      where: { userId, sessionId, version },
      data: { seen: true },
    });
  }
  places(ownerId: number) {
    return this.prisma.attendancePlace.findMany({
      where: { ownerId },
      omit: { ownerId: true },
      orderBy: { name: 'asc' },
    });
  }
  async savePlace(
    ownerId: number,
    place: Omit<AttendancePlace, 'id'>,
    id?: number,
  ) {
    if (id === undefined)
      return this.prisma.attendancePlace.create({
        data: { ...place, ownerId },
        omit: { ownerId: true },
      });
    const [row] = await this.prisma.attendancePlace.updateManyAndReturn({
      where: { id, ownerId },
      data: place,
      omit: { ownerId: true },
    });
    return row ?? null;
  }
  async occurrence(createdBy: number, seriesId: string, occurrence: Date) {
    const row = await this.prisma.attendanceSession.findUnique({
      where: {
        createdBy_seriesId_occurrence: { createdBy, seriesId, occurrence },
      },
      omit: { rosterUserIds: true },
    });
    return row ? this.toDomain(row) : null;
  }

  async create(input: CreateSessionRecord): Promise<AttendanceSession> {
    const owner = await this.prisma.user.findUniqueOrThrow({
      where: {
        id: input.createdBy,
        active: true,
        ...(input.createUnits ? { unitId: { in: input.createUnits } } : {}),
      },
      select: { unitId: true },
    });
    const data = {
      externalId: input.externalId,
      integrationDigest: input.integrationDigest,
      unitId: owner.unitId,
      sourceId: this.prisma.sourceId,
      seriesId: input.seriesId,
      occurrence: input.seriesId ? input.openAt : null,
      schedulePending: true,
      title: input.title,
      latitude: input.latitude,
      longitude: input.longitude,
      radius: input.radius,
      openAt: input.openAt,
      closeAt: input.closeAt,
      createdBy: input.createdBy,
    };
    if (input.seriesId) {
      const [created] = await this.prisma.attendanceSession.createManyAndReturn(
        { data: [data], skipDuplicates: true },
      );
      if (!created)
        throw new ConflictException({
          code: AttendanceSessionErrorCode.OCCURRENCE_EXISTS,
          message: 'Phiên này đã được tạo. Hãy tải lại lịch.',
        });
      return this.toDomain(created);
    }
    return this.toDomain(await this.prisma.attendanceSession.create({ data }));
  }

  async update(
    id: number,
    data: UpdateSessionRecord,
    beforeCommit?: () => Promise<void>,
    expected?: AttendanceSession,
    scope?: SessionScope,
  ): Promise<AttendanceSession> {
    const now = new Date();
    // Đối chiếu phiên ngay trong lệnh ghi, kể cả khi thao tác khác vừa đóng hoặc hủy.
    const args = {
      where: {
        id,
        ...(scope && visibleSessions(scope)),
        ...(expected && {
          updatedAt: expected.updatedAt,
          status: { not: 'cancelled' as const },
          flushedAt: null,
          closeAt: { gt: now },
          openAt: expected.status === 'pending' ? { gt: now } : { lte: now },
        }),
      },
      data: {
        ...data,
        schedulePending:
          data.openAt || data.closeAt || data.status ? true : undefined,
        updatedAt: expected
          ? new Date(Math.max(now.getTime(), expected.updatedAt.getTime() + 1))
          : now,
      },
    };
    return this.prisma.$transaction(async (tx) => {
      const [record] = await tx.attendanceSession.updateManyAndReturn(args);
      if (!record)
        throw new ConflictException({
          code: AttendanceSessionErrorCode.UPDATE_INVALID_STATUS,
          message: 'Phiên đã thay đổi. Hãy tải lại trước khi thao tác.',
        });
      await beforeCommit?.();
      return this.toDomain(record);
    });
  }

  async overdueIds(cutoff: Date) {
    const rows = await this.prisma.attendanceSession.findMany({
      where: {
        status: { not: 'cancelled' },
        flushedAt: null,
        closeAt: { lte: cutoff },
      },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async pendingSchedules() {
    const sessions = await this.prisma.attendanceSession.findMany({
      where: { schedulePending: true },
      omit: { rosterUserIds: true },
    });
    return sessions.map((s) => this.toDomain(s));
  }

  async acknowledgeSchedule({
    id,
    openAt,
    closeAt,
    status,
    updatedAt,
  }: AttendanceSession) {
    // Nếu lịch khác vừa được ghi, lần đặt lịch cũ có thể đã ghi đè Redis.
    await this.prisma.$executeRaw`
      UPDATE attendance_sessions SET schedule_pending = NOT (
        open_at = ${openAt} AND close_at = ${closeAt}
        AND updated_at = ${updatedAt} AND (status = 'cancelled') = ${status === 'cancelled'}
      ) WHERE id = ${id}
    `;
  }

  async isFlushed(id: number) {
    const session = await this.prisma.attendanceSession.findUnique({
      where: { id },
      select: { flushedAt: true },
    });
    return !!session?.flushedAt;
  }

  async participantSessions(userId: number, query: MySessionsDto, now: Date) {
    const report = query.scope === 'report';
    const history = query.scope === 'history';
    const calendar = query.scope === 'calendar';
    const rows = await this.prisma.attendanceSession.findMany({
      where: {
        status: { not: 'cancelled' },
        id:
          (history || report) && query.before
            ? { lt: query.before }
            : undefined,
        closeAt:
          calendar || report ? undefined : history ? { lte: now } : { gt: now },
        openAt: report
          ? {
              lte: now,
              gte: query.from ? new Date(query.from) : undefined,
              lt: query.until ? new Date(query.until) : undefined,
            }
          : calendar
            ? { gte: new Date(query.from!), lt: new Date(query.until!) }
            : history
              ? undefined
              : { lte: now },
        OR: calendar
          ? undefined
          : [
              { rosterUserIds: { array_contains: [userId] } },
              { attendanceRecords: { some: { userId } } },
            ],
      },
      orderBy: { id: 'desc' },
      take: history || report ? (query.limit ?? 20) : undefined,
      omit: { rosterUserIds: true },
    });
    return rows.map((row) => this.toDomain(row));
  }

  async findAll(scope: SessionScope): Promise<AttendanceSession[]> {
    const records = await this.prisma.attendanceSession.findMany({
      where: visibleSessions(scope),
      omit: { rosterUserIds: true },
    });
    return records.map((r) => this.toDomain(r));
  }

  async findById(
    id: number,
    includeRoster = false,
  ): Promise<AttendanceSession | null> {
    const record = await this.prisma.attendanceSession.findUnique({
      where: { id },
      omit: { rosterUserIds: !includeRoster },
    });
    if (!record) return null;
    const session = this.toDomain(record);
    if (includeRoster) {
      const ids = record.rosterUserIds;
      session.rosterUserIds =
        Array.isArray(ids) &&
        ids.every(
          (v): v is number => typeof v === 'number' && Number.isSafeInteger(v),
        )
          ? ids
          : null;
    }
    return session;
  }

  async findByIds(ids: number[]): Promise<AttendanceSession[]> {
    const records = await this.prisma.attendanceSession.findMany({
      where: { id: { in: ids } },
      omit: { rosterUserIds: true },
    });
    return records.map((r) => this.toDomain(r));
  }

  async findByCreator(createdBy: number): Promise<AttendanceSession[]> {
    const records = await this.prisma.attendanceSession.findMany({
      where: { createdBy },
      omit: { rosterUserIds: true },
    });
    return records.map((r) => this.toDomain(r));
  }

  private toDomain(
    record: Omit<PrismaAttendanceSession, 'rosterUserIds'>,
  ): AttendanceSession {
    return {
      id: record.id,
      seriesId: record.seriesId ?? undefined,
      title: record.title,
      latitude: Number(record.latitude),
      longitude: Number(record.longitude),
      radius: Number(record.radius),
      openAt: record.openAt,
      closeAt: record.closeAt,
      // Giá trị này sẽ bị withComputedStatus ghi đè lại, TRỪ trường hợp
      // 'cancelled' (kiểm tra và giữ nguyên trước tiên trong withComputedStatus).
      // Vì vậy phải map đúng 'cancelled' ở đây — nếu không, thông tin huỷ
      // session sẽ bị mất trước khi tới tay withComputedStatus.
      status: record.status === 'cancelled' ? 'cancelled' : 'pending',
      createdBy: record.createdBy,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }
}
