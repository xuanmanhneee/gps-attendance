import type { AttendanceAttemptResult } from '@prisma/client';
import type { AttendanceCheckInResult } from '@gps-attendance/shared';
import type { DurableCheckInRecord } from '../../attendance-record/attendance-record.model';

export interface AttendanceAttemptInput {
  sessionId: number;
  userId: number;
  latitude: number;
  longitude: number;
  accuracy: number;
  distanceToCenter: number;
  deviceId: string;
  isMockLocation: boolean;
  platform?: string;
  model?: string | null;
  metadata?: Record<string, unknown>;
  idempotencyKey?: string;
  requestHash?: string;
}

export interface IAttendanceCheckInAttemptRepository {
  createAttempt(input: AttendanceAttemptInput): Promise<{
    id: string;
    count: number;
    replayResult?: AttendanceCheckInResult;
  }>;
  findIdempotencyResult(
    sessionId: number,
    userId: number,
    idempotencyKey: string,
    requestHash: string,
  ): Promise<AttendanceCheckInResult | null>;
  completeAttempt(
    id: string,
    result: AttendanceAttemptResult,
    reasons: string[],
    record?: DurableCheckInRecord,
  ): Promise<void>;
  getAttemptCount(sessionId: number, userId: number): Promise<number>;
  setAttestationResult(
    id: string,
    input: {
      provider: 'PLAY_INTEGRITY' | 'APP_ATTEST';
      verdict: string;
      reasons: string[];
    },
  ): Promise<void>;
  getDeviceTrustStatus(
    userId: number,
    deviceId: string,
    loadFromDatabase: () => Promise<string>,
    cachedStatus?: { status: string | null; rosterWarmed: boolean },
  ): Promise<string>;
}
