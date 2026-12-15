// store/prisma-attendance-record.repository.ts
import { Injectable } from '@nestjs/common';
import { AttendanceRecord as PrismaAttendanceRecord } from '#prisma/generated/client';

import { AttendanceRecord } from '../../attendance-record.model';
import { IAttendanceRecordRepository } from '../../attendance-record.repository';
import { PrismaService } from '#prisma/prisma.service'; // sửa lại path đúng theo vị trí thật trong project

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

  async bulkUpsert(
    records: AttendanceRecord[],
  ): Promise<'persisted' | 'cancelled'> {
    if (records.length === 0) return 'persisted';
    const { sessionId } = records[0];
    if (records.some((record) => record.sessionId !== sessionId)) {
      throw new Error('Mỗi lần flush chỉ được ghi một phiên');
    }

    return this.prisma.$transaction(async (tx) => {
      // Hủy có thể đã commit sau khi lấy snapshot Redis. Giữ khóa đến khi ghi xong.
      const [session] = await tx.$queryRaw<{ status: string }[]>`
        SELECT status FROM attendance_sessions WHERE id = ${sessionId} FOR UPDATE
      `;
      if (!session || session.status === 'cancelled') return 'cancelled';

      await Promise.all(
        records.map((r) =>
          tx.attendanceRecord.upsert({
            where: {
              sessionId_userId: { sessionId: r.sessionId, userId: r.userId },
            },
            create: {
              sessionId: r.sessionId,
              userId: r.userId,
              status: r.status,
              checkedInAt: r.checkedInAt,
              latitude: r.latitude ?? undefined,
              longitude: r.longitude ?? undefined,
              accuracy: r.accuracy ?? undefined,
              updatedBy: r.updateBy ?? undefined,
            },
            update: {
              status: r.status,
              checkedInAt: r.checkedInAt,
              latitude: r.latitude ?? undefined,
              longitude: r.longitude ?? undefined,
              accuracy: r.accuracy ?? undefined,
              updatedBy: r.updateBy ?? undefined,
            },
          }),
        ),
      );
      return 'persisted';
    });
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
