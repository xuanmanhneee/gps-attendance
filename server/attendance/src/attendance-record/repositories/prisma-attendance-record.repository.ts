import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { StudentAttendanceHistoryItemDto } from '@gps-attendance/shared';
import { PrismaService } from '../../common/database/prisma.service';
import { AttendanceRecord } from '../attendance-record.model';
import {
  AttendanceStatusOverrideInput,
  BufferedAttendanceStatusOverrideInput,
  CreateAttendanceHistoryEventInput,
  IAttendanceRecordRepository,
} from '../attendance-record.repository';

@Injectable()
export class PrismaAttendanceRecordRepository
  implements IAttendanceRecordRepository
{
  constructor(private readonly prisma: PrismaService) {}

  async getRecord(
    sessionId: number,
    userId: number,
  ): Promise<AttendanceRecord | null> {
    const record = await this.prisma.attendanceRecord.findUnique({
      where: {
        sessionId_userId: {
          sessionId,
          userId,
        },
      },
    });

    return record ? this.toModel(record) : null;
  }

  async upsertRecord(
    record: Omit<AttendanceRecord, 'updatedAt'>,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.attendanceRecord.upsert({
        where: {
          sessionId_userId: {
            sessionId: record.sessionId,
            userId: record.userId,
          },
        },
        update: {
          status: record.status,
          deviceId: record.deviceId,
          checkedInAt: record.checkedInAt,
          latitude: record.latitude !== null ? record.latitude : null,
          longitude: record.longitude !== null ? record.longitude : null,
          accuracy: record.accuracy !== null ? record.accuracy : null,
          distanceMeters:
            record.distanceMeters !== null ? record.distanceMeters : null,
          updatedBy: record.updateBy,
        },
        create: {
          sessionId: record.sessionId,
          userId: record.userId,
          status: record.status,
          deviceId: record.deviceId,
          checkedInAt: record.checkedInAt,
          latitude: record.latitude !== null ? record.latitude : null,
          longitude: record.longitude !== null ? record.longitude : null,
          accuracy: record.accuracy !== null ? record.accuracy : null,
          distanceMeters:
            record.distanceMeters !== null ? record.distanceMeters : null,
          updatedBy: record.updateBy,
        },
      }),
    ]);
  }

  async upsertRecords(
    records: Omit<AttendanceRecord, 'updatedAt'>[],
  ): Promise<void> {
    const batchSize = 100;
    for (let start = 0; start < records.length; start += batchSize) {
      const batch = records.slice(start, start + batchSize);
      await this.prisma.$transaction(
        batch.map((record) =>
          this.prisma.attendanceRecord.upsert({
            where: {
              sessionId_userId: {
                sessionId: record.sessionId,
                userId: record.userId,
              },
            },
            update: {
              status: record.status,
              deviceId: record.deviceId,
              checkedInAt: record.checkedInAt,
              latitude: record.latitude,
              longitude: record.longitude,
              accuracy: record.accuracy,
              distanceMeters: record.distanceMeters,
              updatedBy: record.updateBy,
            },
            create: {
              sessionId: record.sessionId,
              userId: record.userId,
              status: record.status,
              deviceId: record.deviceId,
              checkedInAt: record.checkedInAt,
              latitude: record.latitude,
              longitude: record.longitude,
              accuracy: record.accuracy,
              distanceMeters: record.distanceMeters,
              updatedBy: record.updateBy,
            },
          }),
        ),
      );
    }
  }

  async upsertRecordsAndFinalize(
    sessionId: number,
    records: Omit<AttendanceRecord, 'updatedAt'>[],
  ): Promise<void> {
    const batchSize = 100;
    const batchCount = Math.max(1, Math.ceil(records.length / batchSize));

    for (let batchIndex = 0; batchIndex < batchCount; batchIndex += 1) {
      const batch = records.slice(
        batchIndex * batchSize,
        (batchIndex + 1) * batchSize,
      );
      await this.prisma.$transaction(async (transaction) => {
        for (const record of batch) {
          await transaction.attendanceRecord.upsert({
            where: {
              sessionId_userId: {
                sessionId: record.sessionId,
                userId: record.userId,
              },
            },
            update: {
              status: record.status,
              deviceId: record.deviceId,
              checkedInAt: record.checkedInAt,
              latitude: record.latitude,
              longitude: record.longitude,
              accuracy: record.accuracy,
              distanceMeters: record.distanceMeters,
              updatedBy: record.updateBy,
            },
            create: {
              sessionId: record.sessionId,
              userId: record.userId,
              status: record.status,
              deviceId: record.deviceId,
              checkedInAt: record.checkedInAt,
              latitude: record.latitude,
              longitude: record.longitude,
              accuracy: record.accuracy,
              distanceMeters: record.distanceMeters,
              updatedBy: record.updateBy,
            },
          });
        }

        if (batchIndex !== batchCount - 1) return;

        const session = await transaction.attendanceSession.findUnique({
          where: { id: sessionId },
          select: {
            status: true,
            finalizedAt: true,
            externalId: true,
            integrationClientId: true,
          },
        });
        if (!session) {
          throw new Error(`Cannot finalize missing attendance session ${sessionId}`);
        }
        if (session.status === 'cancelled' || session.finalizedAt) return;

        const finalizedAt = new Date();
        await transaction.attendanceSession.update({
          where: { id: sessionId },
          data: { finalizedAt },
        });

        if (session.integrationClientId === null || !session.externalId) return;

        const finalizedRecords =
          await transaction.attendanceRecord.findMany({
            where: { sessionId },
            orderBy: { userId: 'asc' },
            select: {
              status: true,
              checkedInAt: true,
              user: { select: { code: true, fullname: true } },
            },
          });

        const eventId = randomUUID();
        const payload = {
          eventId,
          type: 'session.finalized',
          occurredAt: finalizedAt.toISOString(),
          data: {
            externalId: session.externalId,
            records: finalizedRecords.map((record) => ({
              code: record.user.code,
              fullname: record.user.fullname,
              status: record.status,
              checkedInAt: record.checkedInAt?.toISOString() ?? null,
            })),
          },
        };

        await transaction.webhookDelivery.create({
          data: {
            eventId,
            eventType: 'session.finalized',
            integrationClientId: session.integrationClientId,
            sessionId,
            payload,
            nextAttemptAt: finalizedAt,
          },
        });
      });
    }
  }

  async overridePersistedStatus(
    input: AttendanceStatusOverrideInput,
  ): Promise<AttendanceRecord | null> {
    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.attendanceRecord.findUnique({
        where: {
          sessionId_userId: {
            sessionId: input.sessionId,
            userId: input.userId,
          },
        },
      });
      if (!current) return null;

      const updated = await transaction.attendanceRecord.update({
        where: { id: current.id },
        data: { status: input.status, updatedBy: input.actorId },
      });
      await this.createStatusOverrideEvidence(transaction, input, {
        status: current.status,
      });
      return this.toModel(updated);
    });
  }

  async recordBufferedStatusOverride(
    input: BufferedAttendanceStatusOverrideInput,
  ): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      await this.createStatusOverrideEvidence(transaction, input, {
        status: input.previousStatus,
      });
    });
  }

  private async createStatusOverrideEvidence(
    transaction: Prisma.TransactionClient,
    input: AttendanceStatusOverrideInput,
    oldValue: { status: string },
  ): Promise<void> {
    await transaction.auditLog.create({
      data: {
        actorUserId: input.actorId,
        action: 'ATTENDANCE_STATUS_OVERRIDDEN',
        entityType: 'AttendanceRecord',
        entityId: `${input.sessionId}:${input.userId}`,
        metadata: {
          oldValue,
          newValue: { status: input.status, updatedBy: input.actorId },
          reason: input.reason,
        },
      },
    });
    await transaction.attendanceHistoryEvent.create({
      data: {
        sessionId: input.sessionId,
        userId: input.userId,
        actorId: input.actorId,
        eventType: 'RECORD_UPDATED',
        status: input.status,
        reasons: [],
        note: input.reason,
      },
    });
  }

  async findByUser(userId: number): Promise<AttendanceRecord[]> {
    const records = await this.prisma.attendanceRecord.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
    });

    return records.map((record) => this.toModel(record));
  }

  async findDetailedHistoryByUser(
    userId: number,
  ): Promise<StudentAttendanceHistoryItemDto[]> {
    const records = await this.prisma.attendanceRecord.findMany({
      where: { userId },
      include: {
        session: true,
      },
      orderBy: {
        session: {
          openAt: 'desc',
        },
      },
    });

    const attempts = records.length
      ? await this.prisma.attendanceAttempt.findMany({
          where: {
            userId,
            sessionId: { in: records.map((record) => record.sessionId) },
          },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    const latestAttemptBySession = new Map<number, (typeof attempts)[number]>();
    for (const attempt of attempts) {
      if (!latestAttemptBySession.has(attempt.sessionId)) {
        latestAttemptBySession.set(attempt.sessionId, attempt);
      }
    }

    const now = new Date();

    return records.map((record) => {
      const latestAttempt = latestAttemptBySession.get(record.sessionId);
      let sessionStatus: 'open' | 'pending' | 'closed' | 'cancelled' = 'pending';
      if (record.session.status === 'cancelled') {
        sessionStatus = 'cancelled';
      } else if (now < record.session.openAt) {
        sessionStatus = 'pending';
      } else if (now > record.session.closeAt) {
        sessionStatus = 'closed';
      } else {
        sessionStatus = 'open';
      }

      return {
        id: record.id,
        sessionId: record.sessionId,
        sessionTitle: record.session.title,
        sessionStatus,
        openAt: record.session.openAt.toISOString(),
        closeAt: record.session.closeAt.toISOString(),
        radius: this.toNumber(record.session.radius) ?? 0,
        sessionLatitude: this.toNumber(record.session.latitude) ?? 0,
        sessionLongitude: this.toNumber(record.session.longitude) ?? 0,
        status: record.status as StudentAttendanceHistoryItemDto['status'],
        checkedInAt: record.checkedInAt
          ? record.checkedInAt.toISOString()
          : null,
        deviceId: record.deviceId,
        latitude: this.toNumber(record.latitude),
        longitude: this.toNumber(record.longitude),
        accuracy: this.toNumber(record.accuracy),
        distanceMeters: this.toNumber(record.distanceMeters),
        attemptResult: latestAttempt?.result ?? null,
        attemptReasons: latestAttempt?.reasons ?? [],
        attemptReviewedAt: latestAttempt?.reviewedAt?.toISOString() ?? null,
        attemptReviewNote: latestAttempt?.reviewNote ?? null,
      };
    });
  }

  async findBySession(sessionId: number): Promise<AttendanceRecord[]> {
    const records = await this.prisma.attendanceRecord.findMany({
      where: { sessionId },
      orderBy: { updatedAt: 'desc' },
    });

    return records.map((record) => this.toModel(record));
  }

  async createHistoryEvent(
    event: CreateAttendanceHistoryEventInput,
  ): Promise<void> {
    await this.prisma.attendanceHistoryEvent.create({
      data: {
        sessionId: event.sessionId,
        userId: event.userId,
        actorId: event.actorId ?? null,
        attemptId: event.attemptId ?? null,
        eventType: event.eventType,
        status: event.status ?? null,
        attemptResult: event.attemptResult ?? null,
        reasons: event.reasons ?? [],
        reviewReason: event.reviewReason ?? null,
        note: event.note ?? null,
      },
    });
  }

  async findHistoryEventsByUser(userId: number) {
    const events = await this.prisma.attendanceHistoryEvent.findMany({
      where: { userId },
      include: {
        session: { select: { title: true } },
        actor: { select: { fullname: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return events.map((event) => ({
      id: event.id,
      sessionId: event.sessionId,
      userId: event.userId,
      attemptId: event.attemptId,
      sessionTitle: event.session.title,
      eventType: event.eventType,
      status: event.status,
      attemptResult: event.attemptResult,
      reasons: event.reasons,
      reviewReason: event.reviewReason,
      note: event.note,
      actorName: event.actor?.fullname ?? null,
      createdAt: event.createdAt.toISOString(),
    }));
  }

  async findById(id: number): Promise<StudentAttendanceHistoryItemDto | null> {
    const record = await this.prisma.attendanceRecord.findUnique({
      where: { id },
      include: {
        session: true,
      },
    });

    if (!record) return null;

    const now = new Date();
    let sessionStatus: 'open' | 'pending' | 'closed' | 'cancelled' = 'pending';
    if (record.session.status === 'cancelled') {
      sessionStatus = 'cancelled';
    } else if (now < record.session.openAt) {
      sessionStatus = 'pending';
    } else if (now > record.session.closeAt) {
      sessionStatus = 'closed';
    } else {
      sessionStatus = 'open';
    }

    return {
      id: record.id,
      sessionId: record.sessionId,
      sessionTitle: record.session.title,
      sessionStatus,
      openAt: record.session.openAt.toISOString(),
      closeAt: record.session.closeAt.toISOString(),
      radius: this.toNumber(record.session.radius) ?? 0,
      sessionLatitude: this.toNumber(record.session.latitude) ?? 0,
      sessionLongitude: this.toNumber(record.session.longitude) ?? 0,
      status: record.status as StudentAttendanceHistoryItemDto['status'],
      checkedInAt: record.checkedInAt
        ? record.checkedInAt.toISOString()
        : null,
      deviceId: record.deviceId,
      latitude: this.toNumber(record.latitude),
      longitude: this.toNumber(record.longitude),
      accuracy: this.toNumber(record.accuracy),
      distanceMeters: this.toNumber(record.distanceMeters),
    };
  }

  private toModel(record: {
    sessionId: number;
    userId: number;
    status: string;
    deviceId: string | null;
    checkedInAt: Date | null;
    latitude: number | null | { toNumber: () => number };
    longitude: number | null | { toNumber: () => number };
    accuracy: number | null | { toNumber: () => number };
    distanceMeters: number | null | { toNumber: () => number };
    updatedAt: Date;
    updatedBy: number | null;
  }): AttendanceRecord {
    return {
      sessionId: record.sessionId,
      userId: record.userId,
      status: record.status as AttendanceRecord['status'],
      deviceId: record.deviceId,
      checkedInAt: record.checkedInAt,
      latitude: this.toNumber(record.latitude),
      longitude: this.toNumber(record.longitude),
      accuracy: this.toNumber(record.accuracy),
      distanceMeters: this.toNumber(record.distanceMeters),
      updatedAt: record.updatedAt,
      updateBy: record.updatedBy,
    };
  }

  private toNumber(
    value: number | null | { toNumber: () => number },
  ): number | null {
    if (value === null) return null;
    return typeof value === 'number' ? value : value.toNumber();
  }
}
