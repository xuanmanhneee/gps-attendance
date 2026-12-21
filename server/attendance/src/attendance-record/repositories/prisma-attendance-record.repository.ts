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

const ATTENDANCE_RECORD_BATCH_SIZE = 500;
const sessionHistoryRelations = {
  building: { select: { id: true, code: true, name: true } },
  room: { select: { id: true, code: true, name: true, floor: true } },
  courseSection: {
    select: {
      id: true,
      code: true,
      course: { select: { code: true, name: true } },
    },
  },
} as const;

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
    const sortedRecords = this.sortAndDeduplicateRecords(records);
    for (
      let start = 0;
      start < sortedRecords.length;
      start += ATTENDANCE_RECORD_BATCH_SIZE
    ) {
      const batch = sortedRecords.slice(
        start,
        start + ATTENDANCE_RECORD_BATCH_SIZE,
      );
      await this.prisma.$transaction((transaction) =>
        this.upsertRecordBatch(transaction, batch),
      );
    }
  }

  async upsertRecordsAndFinalize(
    sessionId: number,
    records: Omit<AttendanceRecord, 'updatedAt'>[],
  ): Promise<void> {
    const sortedRecords = this.sortAndDeduplicateRecords(records);
    const batchCount = Math.max(
      1,
      Math.ceil(sortedRecords.length / ATTENDANCE_RECORD_BATCH_SIZE),
    );

    for (let batchIndex = 0; batchIndex < batchCount; batchIndex += 1) {
      const batch = sortedRecords.slice(
        batchIndex * ATTENDANCE_RECORD_BATCH_SIZE,
        (batchIndex + 1) * ATTENDANCE_RECORD_BATCH_SIZE,
      );
      await this.prisma.$transaction(async (transaction) => {
        await this.upsertRecordBatch(transaction, batch);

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

  private async upsertRecordBatch(
    transaction: Prisma.TransactionClient,
    records: Omit<AttendanceRecord, 'updatedAt'>[],
  ): Promise<void> {
    if (records.length === 0) return;

    const values = records.map(
      (record) => Prisma.sql`(
        ${record.sessionId},
        ${record.userId},
        ${record.status}::"AttendanceStatus",
        ${record.deviceId},
        ${record.checkedInAt},
        ${record.latitude},
        ${record.longitude},
        ${record.accuracy},
        ${record.distanceMeters},
        ${record.updateBy},
        CURRENT_TIMESTAMP,
        CURRENT_TIMESTAMP
      )`,
    );

    await transaction.$executeRaw(Prisma.sql`
      INSERT INTO "attendance_records" (
        "session_id",
        "user_id",
        "status",
        "device_id",
        "checked_in_at",
        "latitude",
        "longitude",
        "accuracy",
        "distance_meters",
        "updated_by",
        "created_at",
        "updated_at"
      )
      VALUES ${Prisma.join(values)}
      ON CONFLICT ("session_id", "user_id") DO UPDATE SET
        "status" = EXCLUDED."status",
        "device_id" = EXCLUDED."device_id",
        "checked_in_at" = EXCLUDED."checked_in_at",
        "latitude" = EXCLUDED."latitude",
        "longitude" = EXCLUDED."longitude",
        "accuracy" = EXCLUDED."accuracy",
        "distance_meters" = EXCLUDED."distance_meters",
        "updated_by" = EXCLUDED."updated_by",
        "updated_at" = CURRENT_TIMESTAMP
    `);
  }

  private sortAndDeduplicateRecords(
    records: Omit<AttendanceRecord, 'updatedAt'>[],
  ): Omit<AttendanceRecord, 'updatedAt'>[] {
    const uniqueRecords = new Map<string, Omit<AttendanceRecord, 'updatedAt'>>();
    for (const record of records) {
      uniqueRecords.set(`${record.sessionId}:${record.userId}`, record);
    }

    return [...uniqueRecords.values()].sort(
      (left, right) =>
        left.sessionId - right.sessionId || left.userId - right.userId,
    );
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
        session: { include: sessionHistoryRelations },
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
        courseSection: record.session.courseSection ?? null,
        location: {
          building: record.session.building ?? null,
          room: record.session.room ?? null,
        },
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
        session: { include: sessionHistoryRelations },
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
      courseSection: record.session.courseSection ?? null,
      location: {
        building: record.session.building ?? null,
        room: record.session.room ?? null,
      },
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
