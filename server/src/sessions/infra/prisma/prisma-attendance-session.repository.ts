// repository/prisma-attendance-session.repository.ts
import { Injectable } from '@nestjs/common';
import { AttendanceSession as PrismaAttendanceSession } from '#prisma/generated/client'; // chỉnh path đúng theo project

import {
  AttendanceSession,
  CreateAttendanceSessionRecord,
  UpdateAttendanceSessionRecord,
} from '../../attendance-session.model';
import { IAttendanceSessionRepository } from '../../attendance-session.repository';
import { PrismaService } from '#prisma/prisma.service';

@Injectable()
export class PrismaAttendanceSessionRepository implements IAttendanceSessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    input: CreateAttendanceSessionRecord,
  ): Promise<AttendanceSession> {
    const record = await this.prisma.attendanceSession.create({
      data: {
        title: input.title,
        latitude: input.latitude,
        longitude: input.longitude,
        radius: input.radius,
        openAt: input.openAt,
        closeAt: input.closeAt,
        createdBy: input.createdBy,
      },
    });

    return this.toDomain(record);
  }

  async update(
    id: number,
    data: UpdateAttendanceSessionRecord,
    beforeCommit?: () => Promise<void>,
  ): Promise<AttendanceSession> {
    const args = {
      where: { id },
      data: { ...data, updatedAt: new Date() },
    };
    if (!beforeCommit) {
      return this.toDomain(await this.prisma.attendanceSession.update(args));
    }
    return this.prisma.$transaction(async (tx) => {
      const record = await tx.attendanceSession.update(args);
      await beforeCommit();
      return this.toDomain(record);
    });
  }

  async findAll(): Promise<AttendanceSession[]> {
    const records = await this.prisma.attendanceSession.findMany();
    return records.map((r) => this.toDomain(r));
  }

  async findById(id: number): Promise<AttendanceSession | null> {
    const record = await this.prisma.attendanceSession.findUnique({
      where: { id },
    });
    return record ? this.toDomain(record) : null;
  }

  async findByIds(ids: number[]): Promise<AttendanceSession[]> {
    const records = await this.prisma.attendanceSession.findMany({
      where: { id: { in: ids } },
    });
    return records.map((r) => this.toDomain(r));
  }

  async findByCreator(createdBy: number): Promise<AttendanceSession[]> {
    const records = await this.prisma.attendanceSession.findMany({
      where: { createdBy },
    });
    return records.map((r) => this.toDomain(r));
  }

  private toDomain(record: PrismaAttendanceSession): AttendanceSession {
    return {
      id: record.id,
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
      finalizedAt: record.finalizedAt,
    };
  }
}
