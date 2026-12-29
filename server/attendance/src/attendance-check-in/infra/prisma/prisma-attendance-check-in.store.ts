import { ConflictException, Injectable } from '@nestjs/common';
import { generateUuidV7 } from '../../../common/utils/uuid-v7';

import { PrismaService } from '../../../common/database/prisma.service';
import {
  AttendanceCheckInErrorCode,
  type AttendanceCheckInReason,
  type AttendanceCheckInResult,
} from '@gps-attendance/shared';
import type { AttendanceAttemptResult, Prisma } from '@prisma/client';
import type { AttendanceAttemptInput } from '../../repositories/attendance-check-in-attempt.repository';
import type { DurableCheckInRecord } from '../../../attendance-record/attendance-record.model';
import { IAttendanceCheckInAttemptRepository } from '../../repositories/attendance-check-in-attempt.repository';
import { IAttendanceCheckInDeviceUsageRepository } from '../../repositories/attendance-check-in-device-usage.repository';

@Injectable()
export class PrismaAttendanceCheckInStore
  implements
    IAttendanceCheckInAttemptRepository,
    IAttendanceCheckInDeviceUsageRepository
{
  constructor(private readonly prisma: PrismaService) {}

  async createAttempt(
    input: AttendanceAttemptInput,
  ): Promise<{
    id: string;
    count: number;
    replayResult?: AttendanceCheckInResult;
  }> {
    const queueId = generateUuidV7();
    const attempt = await this.prisma.attendanceAttempt.create({
      data: {
        queueId,
        sessionId: input.sessionId,
        userId: input.userId,
        latitude: input.latitude,
        longitude: input.longitude,
        accuracy: input.accuracy,
        distanceToCenter: input.distanceToCenter,
        deviceId: input.deviceId,
        isMockLocation: input.isMockLocation,
        idempotencyKey: input.idempotencyKey,
        requestHash: input.requestHash,
        ...(input.metadata
          ? { metadata: input.metadata as Prisma.InputJsonValue }
          : {}),
      },
    });

    return {
      id: attempt.queueId!,
      count: await this.getAttemptCount(input.sessionId, input.userId),
    };
  }

  async findIdempotencyResult(
    sessionId: number,
    userId: number,
    idempotencyKey: string,
    requestHash: string,
  ): Promise<AttendanceCheckInResult | null> {
    const attempt = await this.prisma.attendanceAttempt.findFirst({
      where: { sessionId, userId, idempotencyKey },
      select: { requestHash: true, result: true, reasons: true },
    });
    if (!attempt) return null;
    this.assertMatchingRequestHash(attempt.requestHash, requestHash);
    if (!attempt.result) {
      throw new ConflictException({
        code: AttendanceCheckInErrorCode.IDEMPOTENCY_IN_PROGRESS,
        message: 'Yêu cầu điểm danh với Idempotency-Key này đang được xử lý',
      });
    }
    return this.toCheckInResult(attempt.result, attempt.reasons);
  }

  private assertMatchingRequestHash(
    storedHash: string | null,
    requestHash: string | undefined,
  ): void {
    if (storedHash === requestHash) return;
    throw new ConflictException({
      code: AttendanceCheckInErrorCode.IDEMPOTENCY_KEY_REUSED,
      message: 'Idempotency-Key đã được dùng cho payload khác',
    });
  }

  private toCheckInResult(
    result: AttendanceAttemptResult,
    reasons: string[],
  ): AttendanceCheckInResult {
    if (result === 'APPROVED') return { status: 'VALID' };
    if (reasons.length === 0) {
      throw new Error(`Check-in attempt ${result} has no result reasons`);
    }
    return {
      status: result === 'REVIEW' ? 'REVIEW' : 'REJECTED',
      reasons: reasons as [
        AttendanceCheckInReason,
        ...AttendanceCheckInReason[],
      ],
    };
  }

  async completeAttempt(
    id: string,
    result: AttendanceAttemptResult,
    reasons: string[],
    record?: DurableCheckInRecord,
  ): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      const attempt = await transaction.attendanceAttempt.update({
        where: { queueId: id },
        data: { result, reasons },
        select: { id: true, sessionId: true, userId: true },
      });

      if (record?.status === 'present' && result === 'APPROVED') {
        const updated = await transaction.attendanceRecord.updateMany({
          where: {
            sessionId: record.sessionId,
            userId: record.userId,
            status: 'absent',
            updatedBy: null,
          },
          data: {
            status: 'present',
            deviceId: record.deviceId,
            checkedInAt: record.checkedInAt,
            latitude: record.latitude,
            longitude: record.longitude,
            accuracy: record.accuracy,
            distanceMeters: record.distanceMeters,
            updatedBy: record.updatedBy,
          },
        });
        if (updated.count !== 1) {
          throw new ConflictException({
            code: AttendanceCheckInErrorCode.ALREADY_CHECKED_IN,
            message: 'Bạn đã điểm danh phiên học này rồi',
          });
        }
      }

      if (record) {
        await transaction.attendanceCheckInOutbox.createMany({
          data: [
            {
              attemptQueueId: id,
              payload: {
                record: { ...record, updatedAt: new Date().toISOString() },
              } as Prisma.InputJsonValue,
            },
          ],
          skipDuplicates: true,
        });
      } else {
        await transaction.attendanceCheckInOutbox.createMany({
          data: [{ attemptQueueId: id, payload: { record: null } }],
          skipDuplicates: true,
        });
      }

      await transaction.attendanceHistoryEvent.create({
        data: {
          sessionId: attempt.sessionId,
          userId: attempt.userId,
          actorId: attempt.userId,
          attemptId: attempt.id,
          eventType: 'CHECK_IN_ATTEMPT',
          status: result === 'APPROVED' || result === 'REVIEW' ? 'present' : null,
          attemptResult: result,
          reasons,
        },
      });

      const auditEventType =
        result === 'APPROVED'
          ? 'GPS_VALIDATED'
          : result === 'REVIEW'
            ? 'GPS_REVIEW'
            : reasons.includes('DUPLICATE_DEVICE') || reasons.includes('DEVICE_BLOCKED')
              ? 'DEVICE_REJECTED'
              : reasons.includes('TOO_MANY_ATTEMPTS')
                ? 'ATTEMPT_REJECTED'
                : 'GPS_REJECTED';
      await transaction.attendanceHistoryEvent.create({
        data: {
          sessionId: attempt.sessionId,
          userId: attempt.userId,
          actorId: attempt.userId,
          attemptId: attempt.id,
          eventType: auditEventType,
          status: result === 'APPROVED' || result === 'REVIEW' ? 'present' : null,
          attemptResult: result,
          reasons,
        },
      });
    });
  }

  async getAttemptCount(sessionId: number, userId: number): Promise<number> {
    return this.prisma.attendanceAttempt.count({
      where: { sessionId, userId },
    });
  }

  async setAttestationResult(
    id: string,
    input: {
      provider: 'PLAY_INTEGRITY' | 'APP_ATTEST';
      verdict: string;
      reasons: string[];
    },
  ): Promise<void> {
    await this.prisma.attendanceAttempt.update({
      where: { queueId: id },
      data: { attestation: input as Prisma.InputJsonValue },
    });
    const attempt = await this.prisma.attendanceAttempt.findUnique({
      where: { queueId: id },
      select: { sessionId: true, userId: true },
    });
    if (!attempt) {
      throw new Error(`Attendance attempt ${id} was not found`);
    }

    await this.prisma.deviceIntegrityCheck.createMany({
      data: [{
        sourceKey: `${id}:integrity`,
        userId: attempt.userId,
        sessionId: attempt.sessionId,
        provider: input.provider,
        verdict: input.verdict,
        reasons: input.reasons.length ? input.reasons : ['ATTESTATION_OK'],
      }],
      skipDuplicates: true,
    });
  }

  async getDeviceTrustStatus(
    _userId: number,
    _deviceId: string,
    loadFromDatabase: () => Promise<string>,
  ): Promise<string> {
    return loadFromDatabase();
  }

  async isUsed(sessionId: number, deviceId: string, userId?: number): Promise<boolean> {
    // 1. Kiểm tra xem deviceId đã được sử dụng thành công bởi sinh viên khác trong session này chưa
    const [record, attempt] = await Promise.all([
      this.prisma.attendanceRecord.findFirst({
        where: {
          sessionId,
          deviceId,
          status: 'present',
          ...(userId ? { userId: { not: userId } } : {}),
        },
        select: { id: true },
      }),
      this.prisma.attendanceAttempt.findFirst({
        where: {
          sessionId,
          deviceId,
          ...(userId ? { userId: { not: userId } } : {}),
        },
        select: { id: true },
      }),
    ]);

    return record !== null || attempt !== null;
  }

  async markUsed(_sessionId: number, _deviceId: string): Promise<void> {
    // A successful check-in persists deviceId on AttendanceRecord.
  }
}