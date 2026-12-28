import { ConflictException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  AttendanceCheckInReason,
  AttendanceCheckInResult,
} from '@gps-attendance/shared';
import { AttendanceCheckInErrorCode } from '@gps-attendance/shared';
import type { AttendanceAttemptResult } from '@prisma/client';

import type {
  AttendanceAttemptInput,
  IAttendanceCheckInAttemptRepository,
} from '../../repositories/attendance-check-in-attempt.repository';
import { IAttendanceCheckInDeviceUsageRepository } from '../../repositories/attendance-check-in-device-usage.repository';

@Injectable()
export class InMemoryAttendanceCheckInStore
  implements
    IAttendanceCheckInAttemptRepository,
    IAttendanceCheckInDeviceUsageRepository
{
  private readonly attemptTimestamps = new Map<string, number[]>();
  private readonly attempts = new Map<
    string,
    AttendanceAttemptInput & {
      result?: AttendanceAttemptResult;
      reasons?: string[];
    }
  >();

  private readonly deviceUsageBySession = new Map<number, Set<string>>();

  // --- IAttendanceCheckInAttemptRepository ---

  async tryRecordAttempt(
    sessionId: number,
    userId: number,
    maxAttempts: number,
    windowSeconds: number,
  ): Promise<boolean> {
    const key = `${sessionId}:${userId}`;
    const now = Date.now();
    const cutoff = now - windowSeconds * 1000;
    const recentAttempts = (this.attemptTimestamps.get(key) ?? []).filter(
      (timestamp) => timestamp > cutoff,
    );

    if (recentAttempts.length >= maxAttempts) {
      this.attemptTimestamps.set(key, recentAttempts);
      return false;
    }

    recentAttempts.push(now);
    this.attemptTimestamps.set(key, recentAttempts);
    return true;
  }

  async createAttempt(input: AttendanceAttemptInput): Promise<{
    id: string;
    count: number;
    replayResult?: AttendanceCheckInResult;
  }> {
    if (input.idempotencyKey) {
      const existing = [...this.attempts.entries()].find(
        ([, attempt]) =>
          attempt.sessionId === input.sessionId &&
          attempt.userId === input.userId &&
          attempt.idempotencyKey === input.idempotencyKey,
      );
      if (existing) {
        const [id, attempt] = existing;
        this.assertMatchingRequestHash(attempt.requestHash, input.requestHash);
        if (!attempt.result) {
          throw new ConflictException({
            code: AttendanceCheckInErrorCode.IDEMPOTENCY_IN_PROGRESS,
            message: 'Yêu cầu điểm danh với Idempotency-Key này đang được xử lý',
          });
        }
        return {
          id,
          count: 0,
          replayResult: this.toCheckInResult(attempt.result, attempt.reasons ?? []),
        };
      }
    }

    const id = randomUUID();
    const count =
      (await this.getAttemptCount(input.sessionId, input.userId)) + 1;
    this.attempts.set(id, input);
    return { id, count };
  }

  async findIdempotencyResult(
    sessionId: number,
    userId: number,
    idempotencyKey: string,
    requestHash: string,
  ): Promise<AttendanceCheckInResult | null> {
    const attempt = [...this.attempts.values()].find(
      (item) =>
        item.sessionId === sessionId &&
        item.userId === userId &&
        item.idempotencyKey === idempotencyKey,
    );
    if (!attempt) return null;
    this.assertMatchingRequestHash(attempt.requestHash, requestHash);
    if (!attempt.result) {
      throw new ConflictException({
        code: AttendanceCheckInErrorCode.IDEMPOTENCY_IN_PROGRESS,
        message: 'Yêu cầu điểm danh với Idempotency-Key này đang được xử lý',
      });
    }
    return this.toCheckInResult(attempt.result, attempt.reasons ?? []);
  }

  private assertMatchingRequestHash(
    storedHash: string | undefined,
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
    if (!reasons.length) throw new Error('Check-in result has no reasons');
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
  ): Promise<void> {
    const attempt = this.attempts.get(id);
    if (attempt) {
      attempt.result = result;
      attempt.reasons = reasons;
    }
  }

  async getAttemptCount(sessionId: number, userId: number): Promise<number> {
    return [...this.attempts.values()].filter(
      (attempt) =>
        attempt.sessionId === sessionId && attempt.userId === userId,
    ).length;
  }

  async setAttestationResult(): Promise<void> {}

  async getDeviceTrustStatus(
    _userId: number,
    _deviceId: string,
    loadFromDatabase: () => Promise<string>,
  ): Promise<string> {
    return loadFromDatabase();
  }

  // --- IAttendanceCheckInDeviceUsageRepository ---

  async isUsed(sessionId: number, deviceId: string): Promise<boolean> {
    return this.deviceUsageBySession.get(sessionId)?.has(deviceId) ?? false;
  }

  async markUsed(sessionId: number, deviceId: string): Promise<void> {
    let deviceSet = this.deviceUsageBySession.get(sessionId);

    if (!deviceSet) {
      deviceSet = new Set();
      this.deviceUsageBySession.set(sessionId, deviceSet);
    }

    if (deviceSet.has(deviceId)) {
      return;
    }

    deviceSet.add(deviceId);
  }
}
