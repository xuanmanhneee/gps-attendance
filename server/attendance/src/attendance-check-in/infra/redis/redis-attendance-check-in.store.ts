import { randomUUID } from 'node:crypto';
import { generateUuidV7 } from '../../../common/utils/uuid-v7';
import {
  ConflictException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import type {
  AttendanceAttempt,
  AttendanceAttemptResult,
  AttendanceHistoryEventType,
  Prisma,
} from '@prisma/client';
import {
  AttendanceCheckInErrorCode,
  type AttendanceCheckInReason,
  type AttendanceCheckInResult,
} from '@gps-attendance/shared';

import { PrismaService } from '../../../common/database/prisma.service';
import { AttendanceRecordsService } from '../../../attendance-record/attendance-records.service';
import { RedisService } from '../../../redis/redis.service';
import { MonitoringService } from '../../../health/monitoring.service';
import {
  DEVICE_TRUST_CACHE_TTL_SECONDS,
  deviceTrustCacheKey,
  deviceTrustWarmCacheKey,
} from '../../../device-trust/device-trust-cache';
import type {
  AttendanceAttemptInput,
  IAttendanceCheckInAttemptRepository,
} from '../../repositories/attendance-check-in-attempt.repository';
import type { IAttendanceCheckInDeviceUsageRepository } from '../../repositories/attendance-check-in-device-usage.repository';
import type { DurableCheckInRecord } from '../../../attendance-record/attendance-record.model';
import { shouldRunBackgroundWorkers } from '../../../app-role';
import { AttendanceEventTopic, AttendanceEventType } from '@gps-attendance/shared';
import {
  isCdcOutboxEnabled,
  type CdcCheckInEventPayload,
} from '../kafka/kafka-attendance-consumer.service';

const ATTEMPT_QUEUE_KEY = 'attendance:attempts:queue';
const ATTEMPT_PENDING_KEY = 'attendance:attempts:pending';
const ATTEMPT_PENDING_INDEX_KEY = 'attendance:attempts:pending-index';
const ATTEMPT_DEAD_LETTER_KEY = 'attendance:attempts:dead-letter';
const DEVICE_TTL_SECONDS = 86_400;
const ATTEMPT_WINDOW_MS = 120_000;
const ATTEMPT_BATCH_SIZE = 250;
const ABANDONED_ATTEMPT_MS = 300_000;
const WORKER_LOCK_TTL_SECONDS = 60;
const OUTBOX_MAX_ATTEMPTS = 8;
const OUTBOX_BATCH_SIZE = 250;
const OUTBOX_MAX_BATCHES_PER_TICK = 4;
const OUTBOX_RETENTION_MS = 60 * 60_000;
const OUTBOX_PRUNE_INTERVAL_MS = 60_000;
const OUTBOX_PRUNE_LIMIT = 5_000;
const OUTBOX_LEASE_MS = 60_000;
const OUTBOX_RETRY_CAP_MS = 60_000;

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2002'
  );
}

function asCheckInResult(
  result: AttendanceAttemptResult,
  reasons: string[],
): AttendanceCheckInResult {
  if (result === 'APPROVED') return { status: 'VALID' };
  if (reasons.length === 0) {
    throw new Error(`Check-in attempt ${result} has no result reasons`);
  }

  return {
    status: result === 'REVIEW' ? 'REVIEW' : 'REJECTED',
    reasons: reasons as [AttendanceCheckInReason, ...AttendanceCheckInReason[]],
  };
}

const attemptQueueShardKey = (shard: number) =>
  `${ATTEMPT_QUEUE_KEY}:shard:${shard}`;
const workerLockKey = (shard: number) =>
  `attendance:attempts:worker-lock:${shard}`;
const shardIndexReadyKey = (shards: number) =>
  `attendance:attempts:shard-index-ready:${shards}`;

function readWorkerShardCount(): number {
  const raw = process.env.WORKER_SHARDS;
  const value = raw?.trim();
  if (value && !/^\d+$/.test(value)) {
    throw new Error('WORKER_SHARDS must be a positive integer');
  }
  const shards = value ? Number(value) : 1;
  if (!Number.isSafeInteger(shards) || shards < 1) {
    throw new Error('WORKER_SHARDS must be a positive integer');
  }
  return shards;
}

const attemptCountKey = (sessionId: number, userId: number) =>
  `attendance:attempts:count:${sessionId}:${userId}`;
const deviceClaimKey = (sessionId: number, deviceId: string) =>
  `attendance:device:${sessionId}:${deviceId}`;
type AttestationResult = {
  provider: string;
  verdict: string;
  reasons: string[];
};

type QueuedAttempt = {
  id: string;
  input: AttendanceAttemptInput;
  createdAt: string;
  result?: AttendanceAttemptResult;
  reasons: string[];
  attestation?: AttestationResult;
};

type QueuedAttemptWire = Omit<QueuedAttempt, 'reasons' | 'attestation'> & {
  reasons?: unknown;
  reasonsJson?: unknown;
  attestation?: unknown;
  attestationJson?: unknown;
};

type QueuedDevice = {
  userId: number;
  deviceId: string;
  platform: string;
  model: string | null;
  lastSeenAt: Date;
};

const INCREMENT_ATTEMPT_COUNT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return count
`;

const CREATE_ATTEMPT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local attempt = cjson.decode(ARGV[3])
attempt.id = ARGV[2]
attempt.createdAt = ARGV[4]
redis.call('HSET', KEYS[2], ARGV[2], cjson.encode(attempt))
redis.call('ZADD', KEYS[3], ARGV[5], ARGV[2])
return count
`;

const COMPLETE_ATTEMPT_SCRIPT = `
local raw = redis.call('HGET', KEYS[1], ARGV[1])
if not raw then return 0 end
local attempt = cjson.decode(raw)
attempt.result = ARGV[2]
attempt.reasonsJson = ARGV[3]
redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(attempt))
redis.call('ZREM', KEYS[2], ARGV[1])
redis.call('ZADD', KEYS[3], ARGV[4], ARGV[1])
local shard = tonumber(attempt.input.sessionId) % tonumber(ARGV[5])
redis.call('ZADD', KEYS[4 + shard], ARGV[4], ARGV[1])
return 1
`;

const SET_ATTESTATION_SCRIPT = `
local raw = redis.call('HGET', KEYS[1], ARGV[1])
if not raw then return 0 end
local attempt = cjson.decode(raw)
attempt.attestationJson = ARGV[2]
redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(attempt))
return 1
`;

const PROMOTE_ABANDONED_SCRIPT = `
local ids = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', ARGV[1], 'LIMIT', 0, ARGV[2])
for _, id in ipairs(ids) do
  local raw = redis.call('HGET', KEYS[2], id)
  if raw then
    local attempt = cjson.decode(raw)
    if not attempt.result then
      attempt.result = 'REJECTED'
      attempt.reasonsJson = '["ATTEMPT_INCOMPLETE"]'
      redis.call('HSET', KEYS[2], id, cjson.encode(attempt))
      redis.call('ZADD', KEYS[3], ARGV[3], id)
      local shard = tonumber(attempt.input.sessionId) % tonumber(ARGV[4])
      redis.call('ZADD', KEYS[4 + shard], ARGV[3], id)
    end
  end
  redis.call('ZREM', KEYS[1], id)
end
return #ids
`;

const ACK_ATTEMPTS_SCRIPT = `
local shards = tonumber(ARGV[1])
for i = 2, #ARGV do
  local id = ARGV[i]
  local raw = redis.call('HGET', KEYS[2], id)
  if raw then
    local attempt = cjson.decode(raw)
    local shard = tonumber(attempt.input.sessionId) % shards
    redis.call('ZREM', KEYS[3 + shard], id)
  end
  redis.call('ZREM', KEYS[1], id)
  redis.call('HDEL', KEYS[2], id)
end
return #ARGV - 1
`;

const PARK_ORPHANED_ATTEMPTS_SCRIPT = `
for i = 1, #ARGV - 1, 3 do
  local id = ARGV[i]
  local raw = redis.call('HGET', KEYS[1], id)
  if raw then
    local attempt = cjson.decode(raw)
    local shard = tonumber(attempt.input.sessionId) % tonumber(ARGV[#ARGV])
    redis.call('HSET', KEYS[3], id, cjson.encode({
      reason = 'SESSION_NOT_FOUND',
      sessionId = ARGV[i + 1],
      parkedAt = ARGV[i + 2],
      payload = raw
    }))
    redis.call('ZREM', KEYS[4 + shard], id)
  end
  redis.call('ZREM', KEYS[2], id)
  redis.call('HDEL', KEYS[1], id)
end
return (#ARGV - 1) / 3
`;

const INITIALIZE_ATTEMPT_SHARD_INDEX_SCRIPT = `
local marker = KEYS[#KEYS]
if redis.call('GET', marker) == ARGV[1] then return 0 end

for i = 3, #KEYS - 1 do
  redis.call('DEL', KEYS[i])
end

local entries = redis.call('ZRANGE', KEYS[1], 0, -1, 'WITHSCORES')
local shards = tonumber(ARGV[1])
for i = 1, #entries, 2 do
  local id = entries[i]
  local raw = redis.call('HGET', KEYS[2], id)
  if raw then
    local attempt = cjson.decode(raw)
    local sessionId = tonumber(attempt.input.sessionId)
    if sessionId then
      local shard = sessionId % shards
      redis.call('ZADD', KEYS[3 + shard], entries[i + 1], id)
    end
  end
end

redis.call('SET', marker, ARGV[1])
return #entries / 2
`;

const RELEASE_LOCK_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

@Injectable()
export class RedisAttendanceCheckInStore
  implements
    IAttendanceCheckInAttemptRepository,
    IAttendanceCheckInDeviceUsageRepository,
    OnModuleInit,
    OnModuleDestroy
{
  private readonly logger = new Logger(RedisAttendanceCheckInStore.name);
  private readonly workerShards = readWorkerShardCount();
  private readonly attemptQueueShardKeys = Array.from(
    { length: this.workerShards },
    (_, shard) => attemptQueueShardKey(shard),
  );
  private processing = false;
  private shardIndexInitialized = false;
  private workerInterval: ReturnType<typeof setInterval> | undefined;
  private lastIncompleteAttemptRecoveryAt = 0;
  private lastOutboxPruneAt = 0;
  private readonly pendingAttestations = new Map<string, AttestationResult>();

  constructor(
    private readonly redisService: RedisService,
    private readonly prisma: PrismaService,
    private readonly attendanceRecordsService: AttendanceRecordsService,
    @Optional() private readonly monitoringService?: MonitoringService,
  ) {}

  onModuleInit(): void {
    if (!shouldRunBackgroundWorkers()) return;
    this.workerInterval = setInterval(() => {
      void this.flushQueuedAttempts();
    }, 250);
  }

  onModuleDestroy(): void {
    if (this.workerInterval) clearInterval(this.workerInterval);
  }

  async createAttempt(
    input: AttendanceAttemptInput,
  ): Promise<{
    id: string;
    count: number;
    replayResult?: AttendanceCheckInResult;
  }> {
    const id = generateUuidV7();
    const now = Date.now();
    try {
      await this.prisma.attendanceAttempt.create({
        data: {
          queueId: id,
          sessionId: input.sessionId,
          userId: input.userId,
          latitude: input.latitude,
          longitude: input.longitude,
          accuracy: input.accuracy,
          distanceToCenter: input.distanceToCenter,
          deviceId: input.deviceId,
          isMockLocation: input.isMockLocation,
          serverTimestamp: new Date(now),
          createdAt: new Date(now),
          idempotencyKey: input.idempotencyKey,
          requestHash: input.requestHash,
          ...(input.metadata
            ? { metadata: input.metadata as Prisma.InputJsonValue }
            : {}),
        },
      });
    } catch (error) {
      if (!input.idempotencyKey || !isUniqueConstraintError(error)) throw error;

      const existing = await this.prisma.attendanceAttempt.findFirst({
        where: {
          sessionId: input.sessionId,
          userId: input.userId,
          idempotencyKey: input.idempotencyKey,
        },
        select: {
          queueId: true,
          requestHash: true,
          result: true,
          reasons: true,
        },
      });
      if (!existing?.queueId) throw error;
      this.assertMatchingRequestHash(existing.requestHash, input.requestHash);
      if (!existing.result) {
        const replayResult = await this.waitForIdempotencyResult(
          input.sessionId,
          input.userId,
          input.idempotencyKey,
          input.requestHash,
        );
        if (!replayResult) throw error;
        return { id: existing.queueId, count: 0, replayResult };
      }
      return {
        id: existing.queueId,
        count: 0,
        replayResult: asCheckInResult(existing.result, existing.reasons),
      };
    }

    // Chế độ CDC không dùng queue Redis pending nên chỉ tăng counter giới hạn tần suất (tránh rò rỉ bộ nhớ Redis).
    const raw = isCdcOutboxEnabled()
      ? await this.redisService.eval(
          INCREMENT_ATTEMPT_COUNT_SCRIPT,
          [attemptCountKey(input.sessionId, input.userId)],
          [String(ATTEMPT_WINDOW_MS)],
        )
      : await this.redisService.eval(
          CREATE_ATTEMPT_SCRIPT,
          [
            attemptCountKey(input.sessionId, input.userId),
            ATTEMPT_PENDING_KEY,
            ATTEMPT_PENDING_INDEX_KEY,
          ],
          [
            String(ATTEMPT_WINDOW_MS),
            id,
            JSON.stringify({ input }),
            new Date(now).toISOString(),
            String(now),
          ],
        );
    const count = Number(raw);
    if (!Number.isSafeInteger(count) || count < 1) {
      throw new Error('Redis returned an invalid check-in attempt count');
    }
    return { id, count };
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
      return this.waitForIdempotencyResult(
        sessionId,
        userId,
        idempotencyKey,
        requestHash,
      );
    }
    return asCheckInResult(attempt.result, attempt.reasons);
  }

  private async waitForIdempotencyResult(
    sessionId: number,
    userId: number,
    idempotencyKey: string,
    requestHash: string | undefined,
  ): Promise<AttendanceCheckInResult> {
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const attempt = await this.prisma.attendanceAttempt.findFirst({
        where: { sessionId, userId, idempotencyKey },
        select: { requestHash: true, result: true, reasons: true },
      });
      if (!attempt) {
        throw new Error('Idempotent check-in reservation disappeared');
      }
      this.assertMatchingRequestHash(attempt.requestHash, requestHash);
      if (attempt.result) return asCheckInResult(attempt.result, attempt.reasons);
    }
    throw new ConflictException({
      code: AttendanceCheckInErrorCode.IDEMPOTENCY_IN_PROGRESS,
      message: 'Yêu cầu điểm danh với Idempotency-Key này đang được xử lý',
    });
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

  async completeAttempt(
    id: string,
    result: AttendanceAttemptResult,
    reasons: string[],
    record?: DurableCheckInRecord,
  ): Promise<void> {
    const completedAt = new Date();
    const outboxRecord = record
      ? { ...record, updatedAt: completedAt.toISOString() }
      : null;

    const attestation = this.pendingAttestations.get(id);
    try {
      await this.prisma.$transaction(async (transaction) => {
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
              updatedAt: completedAt,
            },
          });
          if (updated.count !== 1) {
            const current = await transaction.attendanceRecord.findUnique({
              where: {
                sessionId_userId: {
                  sessionId: record.sessionId,
                  userId: record.userId,
                },
              },
              select: { status: true, deviceId: true, checkedInAt: true },
            });
            const isSameCommit =
              current?.status === 'present' &&
              current.deviceId === record.deviceId &&
              current.checkedInAt?.getTime() ===
                record.checkedInAt?.getTime();
            if (!isSameCommit) {
              throw new ConflictException({
                code:
                  current?.status === 'present'
                    ? AttendanceCheckInErrorCode.ALREADY_CHECKED_IN
                    : AttendanceCheckInErrorCode.DUPLICATE_DEVICE,
                message:
                  current?.status === 'present'
                    ? 'Bạn đã điểm danh phiên học này rồi'
                    : 'Thiết bị đã được sử dụng trong phiên điểm danh này',
              });
            }
          }
        }

        const updatedAttempt = await transaction.attendanceAttempt.update({
          where: { queueId: id },
          data: {
            result,
            reasons,
            ...(attestation
              ? { attestation: attestation as Prisma.InputJsonValue }
              : {}),
          },
        });
        if (isCdcOutboxEnabled()) {
          // Chế độ CDC: ghi duy nhất vào outbox_events để Debezium phát lên Kafka (không ghi polling outbox).
          const cdcPayload: CdcCheckInEventPayload = {
            attemptId: updatedAttempt.id,
            attemptQueueId: id,
            sessionId: updatedAttempt.sessionId,
            userId: updatedAttempt.userId,
            latitude: Number(updatedAttempt.latitude),
            longitude: Number(updatedAttempt.longitude),
            accuracy: Number(updatedAttempt.accuracy),
            distanceToCenter: Number(updatedAttempt.distanceToCenter),
            deviceId: updatedAttempt.deviceId,
            isMockLocation: updatedAttempt.isMockLocation,
            createdAt: updatedAttempt.createdAt.toISOString(),
            result,
            reasons,
            metadata:
              updatedAttempt.metadata &&
              typeof updatedAttempt.metadata === 'object' &&
              !Array.isArray(updatedAttempt.metadata)
                ? (updatedAttempt.metadata as Record<string, unknown>)
                : null,
            attestation: attestation
              ? {
                  provider: attestation.provider as
                    | 'PLAY_INTEGRITY'
                    | 'APP_ATTEST',
                  verdict: attestation.verdict,
                  reasons: attestation.reasons,
                }
              : null,
            record: record
              ? {
                  sessionId: record.sessionId,
                  userId: record.userId,
                  status: record.status,
                  deviceId: record.deviceId,
                  checkedInAt: record.checkedInAt
                    ? record.checkedInAt.toISOString()
                    : null,
                  latitude: record.latitude,
                  longitude: record.longitude,
                  accuracy: record.accuracy,
                  distanceMeters: record.distanceMeters,
                  updatedBy: record.updatedBy,
                  reasons: record.reasons,
                }
              : null,
          };
          await transaction.outboxEvent.create({
            data: {
              id,
              aggregateType: 'attendance',
              aggregateId: `${updatedAttempt.sessionId}:${updatedAttempt.userId}`,
              eventType: AttendanceEventType.CHECKED_IN,
              eventVersion: 1,
              topic: AttendanceEventTopic.EVENTS,
              payload: cdcPayload as unknown as Prisma.InputJsonValue,
            },
          });
        } else {
          await transaction.attendanceCheckInOutbox.createMany({
            data: [
              {
                attemptQueueId: id,
                payload: { record: outboxRecord },
              },
            ],
            skipDuplicates: true,
          });
        }
      });
    } catch (error) {
      if (record?.status === 'present' && isUniqueConstraintError(error)) {
        throw new ConflictException({
          code: AttendanceCheckInErrorCode.DUPLICATE_DEVICE,
          message: 'Thiết bị đã được sử dụng trong phiên điểm danh này',
        });
      }
      throw error;
    } finally {
      this.pendingAttestations.delete(id);
    }

    if (record) {
      try {
        await this.attendanceRecordsService.syncCommittedCheckIn(record);
      } catch (error) {
        this.logger.warn(
          `Check-in ${id} is durable but its live Redis buffer could not be updated: ${(error as Error).message}`,
        );
      }
    }

    if (isCdcOutboxEnabled()) {
      // Ở chế độ CDC, Kafka consumer sẽ xử lý hậu kỳ và đồng bộ Redis buffer; không đẩy trùng vào hàng đợi polling.
      return;
    }

    try {
      const completed = await this.redisService.eval(
        COMPLETE_ATTEMPT_SCRIPT,
        [
          ATTEMPT_PENDING_KEY,
          ATTEMPT_PENDING_INDEX_KEY,
          ATTEMPT_QUEUE_KEY,
          ...this.attemptQueueShardKeys,
        ],
        [
          id,
          result,
          JSON.stringify(reasons),
          String(completedAt.getTime()),
          String(this.workerShards),
        ],
      );
      if (Number(completed) !== 1) {
        this.logger.warn(
          `Check-in attempt ${id} is durable but missing from the Redis queue; outbox recovery will process it`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Check-in attempt ${id} is durable but could not be queued in Redis: ${(error as Error).message}`,
      );
    }
  }

  async setAttestationResult(
    id: string,
    input: AttestationResult,
  ): Promise<void> {
    // Giữ kết quả attestation trong bộ nhớ để ghi gộp cùng UPDATE trong completeAttempt,
    // giảm 1 round-trip PostgreSQL trên mỗi request check-in.
    this.pendingAttestations.set(id, input);

    try {
      const updated = await this.redisService.eval(
        SET_ATTESTATION_SCRIPT,
        [ATTEMPT_PENDING_KEY],
        [id, JSON.stringify(input)],
      );
      if (Number(updated) !== 1) {
        this.logger.warn(
          `Durable attestation for check-in attempt ${id} is missing from Redis`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Durable attestation for check-in attempt ${id} could not be mirrored to Redis: ${(error as Error).message}`,
      );
    }
  }

  async getAttemptCount(sessionId: number, userId: number): Promise<number> {
    const count = await this.redisService.get(
      attemptCountKey(sessionId, userId),
    );
    return count ? Number(count) : 0;
  }

  async getDeviceTrustStatus(
    userId: number,
    deviceId: string,
    loadFromDatabase: () => Promise<string>,
    cachedStatus?: { status: string | null; rosterWarmed: boolean },
  ): Promise<string> {
    const key = deviceTrustCacheKey(userId, deviceId);
    const cached = cachedStatus
      ? cachedStatus.status
      : await this.redisService.get(key);
    if (cached) return cached;

    const rosterWarmed = cachedStatus
      ? cachedStatus.rosterWarmed
      : (await this.redisService.exists(deviceTrustWarmCacheKey(userId))) === 1;
    if (rosterWarmed) {
      return 'UNVERIFIED';
    }

    const trustStatus = await loadFromDatabase();
    const stored = await this.redisService.set(key, trustStatus, {
      ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS,
      ifNotExists: true,
    });
    return stored === 'OK'
      ? trustStatus
      : ((await this.redisService.get(key)) ?? trustStatus);
  }

  async setDeviceTrustStatus(
    userId: number,
    deviceId: string,
    trustStatus: string,
  ): Promise<void> {
    await this.redisService.set(
      deviceTrustCacheKey(userId, deviceId),
      trustStatus,
      { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
    );
  }

  async isUsed(
    sessionId: number,
    deviceId: string,
    userId?: number,
  ): Promise<boolean> {
    const owner = await this.redisService.get(
      deviceClaimKey(sessionId, deviceId),
    );
    return owner !== null && (userId === undefined || owner !== String(userId));
  }

  async markUsed(_sessionId: number, _deviceId: string): Promise<void> {
    // The attendance record buffer claims the device atomically with the record.
  }

  async flushQueuedAttempts(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      await this.recoverIncompleteAttempts();
      if (isCdcOutboxEnabled()) return;
      await this.flushCheckInOutbox();
      await this.pruneProcessedOutbox();
      await this.initializeAttemptShardIndex();
      await this.promoteAbandonedAttempts();
      for (let shard = 0; shard < this.workerShards; shard += 1) {
        await this.flushQueuedAttemptsForShard(shard);
      }
    } catch (error) {
      this.logger.error(
        `Unable to flush asynchronous check-in batch: ${(error as Error).message}`,
        (error as Error).stack,
      );
    } finally {
      this.processing = false;
    }
  }

  private async recoverIncompleteAttempts(): Promise<void> {
    const now = Date.now();
    if (now - this.lastIncompleteAttemptRecoveryAt < 5_000) return;
    this.lastIncompleteAttemptRecoveryAt = now;

    const expiredBefore = new Date(now - ABANDONED_ATTEMPT_MS);
    const attempts = await this.prisma.attendanceAttempt.findMany({
      where: { result: null, createdAt: { lt: expiredBefore } },
      orderBy: { createdAt: 'asc' },
      take: 100,
      select: { id: true, queueId: true },
    });

    for (const attempt of attempts) {
      const attemptQueueId = attempt.queueId;
      if (!attemptQueueId) continue;
      await this.prisma.$transaction(async (transaction) => {
        const updated = await transaction.attendanceAttempt.updateMany({
          where: { id: attempt.id, result: null },
          data: { result: 'REJECTED', reasons: ['ATTEMPT_INCOMPLETE'] },
        });
        if (updated.count === 0) return;
        if (isCdcOutboxEnabled()) return;
        await transaction.attendanceCheckInOutbox.createMany({
          data: [
            {
              attemptQueueId,
              payload: { record: null },
            },
          ],
          skipDuplicates: true,
        });
      });
    }
  }

  private async flushCheckInOutbox(): Promise<void> {
    if (isCdcOutboxEnabled()) return;
    for (let batch = 0; batch < OUTBOX_MAX_BATCHES_PER_TICK; batch += 1) {
      const now = new Date();
      const due = await this.prisma.attendanceCheckInOutbox.findMany({
        where: {
          status: { in: ['pending', 'processing'] },
          nextAttemptAt: { lte: now },
        },
        orderBy: [{ nextAttemptAt: 'asc' }, { id: 'asc' }],
        take: OUTBOX_BATCH_SIZE,
      });
      if (due.length === 0) return;

      if (due.length > 1) {
        const leaseUntil = new Date(now.getTime() + OUTBOX_LEASE_MS);
        const claimed = await this.prisma.attendanceCheckInOutbox.updateMany({
          where: {
            id: { in: due.map((event) => event.id) },
            status: { in: ['pending', 'processing'] },
            nextAttemptAt: { lte: now },
          },
          data: {
            status: 'processing',
            nextAttemptAt: leaseUntil,
          },
        });
        if (claimed.count === due.length) {
          await this.processClaimedOutboxBatch(due, now);
          if (due.length < OUTBOX_BATCH_SIZE) return;
          continue;
        }
        // Nếu có nhiều worker cạnh tranh claim, chuyển về claim lẻ từng event để đảm bảo an toàn.
      }

      for (const event of due) {
        await this.processSingleOutboxEvent(event, now, true);
      }
      if (due.length < OUTBOX_BATCH_SIZE) return;
    }
  }

  private async pruneProcessedOutbox(): Promise<void> {
    const now = Date.now();
    if (now - this.lastOutboxPruneAt < OUTBOX_PRUNE_INTERVAL_MS) return;
    this.lastOutboxPruneAt = now;

    if (typeof this.prisma.$executeRaw !== 'function') return;
    const cutoff = new Date(now - OUTBOX_RETENTION_MS);
    try {
      await this.prisma.$executeRaw`
        DELETE FROM "attendance_checkin_outbox"
        WHERE "id" IN (
          SELECT "id"
          FROM "attendance_checkin_outbox"
          WHERE "status" = 'processed' AND "processed_at" < ${cutoff}
          ORDER BY "processed_at" ASC
          LIMIT ${OUTBOX_PRUNE_LIMIT}
        )
      `;
    } catch (error) {
      this.logger.warn(
        `Unable to prune processed outbox rows: ${(error as Error).message}`,
      );
    }
  }

  private async processClaimedOutboxBatch(
    events: Array<{
      id: number;
      attemptQueueId: string;
      payload: Prisma.JsonValue;
      status: string;
      attempts: number;
    }>,
    now: Date,
  ): Promise<void> {
    try {
      const attempts = await this.prisma.attendanceAttempt.findMany({
        where: {
          queueId: { in: events.map((event) => event.attemptQueueId) },
        },
      });
      const attemptByQueueId = new Map(
        attempts
          .filter((attempt): attempt is AttendanceAttempt & { queueId: string } =>
            Boolean(attempt.queueId),
          )
          .map((attempt) => [attempt.queueId, attempt]),
      );

      const ready: Array<{
        event: (typeof events)[number];
        queuedAttempt: QueuedAttempt;
        persistedAttempt: Pick<
          AttendanceAttempt,
          'id' | 'queueId' | 'sessionId' | 'userId'
        >;
        record: DurableCheckInRecord | null;
      }> = [];
      for (const event of events) {
        const attempt = attemptByQueueId.get(event.attemptQueueId);
        if (!attempt?.result) {
          await this.recordOutboxFailure(
            event,
            new Error(
              `Outbox event ${event.id} has no completed attendance attempt`,
            ),
          );
          continue;
        }
        try {
          ready.push({
            event,
            queuedAttempt: this.queuedAttemptFromDatabase(attempt),
            persistedAttempt: {
              id: attempt.id,
              queueId: attempt.queueId,
              sessionId: attempt.sessionId,
              userId: attempt.userId,
            },
            record: this.decodeOutboxRecord(event.payload),
          });
        } catch (error) {
          await this.recordOutboxFailure(event, error);
        }
      }
      if (ready.length === 0) return;

      await this.persistBatch(
        ready.map((item) => item.queuedAttempt),
        ready.map((item) => item.persistedAttempt),
      );

      const syncResults = await Promise.allSettled(
        ready.map(async (item) => {
          if (item.record) {
            await this.attendanceRecordsService.syncCommittedCheckIn(
              item.record,
            );
          }
          return item.event;
        }),
      );

      const succeededIds: number[] = [];
      for (let index = 0; index < syncResults.length; index += 1) {
        const result = syncResults[index];
        if (result.status === 'fulfilled') {
          succeededIds.push(result.value.id);
        } else {
          await this.recordOutboxFailure(ready[index].event, result.reason);
        }
      }
      if (succeededIds.length > 0) {
        await this.prisma.attendanceCheckInOutbox.updateMany({
          where: { id: { in: succeededIds }, status: 'processing' },
          data: {
            status: 'processed',
            processedAt: new Date(),
            lastError: null,
          },
        });
      }
    } catch {
      // Nếu batch thất bại (ví dụ 1 bản ghi lỗi hoặc DB thoáng gián đoạn),
      // fallback xử lý lẻ từng event để không chặn các event hợp lệ còn lại.
      for (const event of events) {
        await this.processSingleOutboxEvent(event, now, false);
      }
    }
  }

  private async processSingleOutboxEvent(
    event: {
      id: number;
      attemptQueueId: string;
      payload: Prisma.JsonValue;
      status: string;
      attempts: number;
    },
    now: Date,
    claimFirst: boolean,
  ): Promise<void> {
    if (claimFirst) {
      const claimed = await this.prisma.attendanceCheckInOutbox.updateMany({
        where: {
          id: event.id,
          status: event.status as 'pending' | 'processing',
          nextAttemptAt: { lte: now },
        },
        data: {
          status: 'processing',
          nextAttemptAt: new Date(now.getTime() + OUTBOX_LEASE_MS),
        },
      });
      if (claimed.count !== 1) return;
    }

    try {
      const attempt = await this.prisma.attendanceAttempt.findUnique({
        where: { queueId: event.attemptQueueId },
      });
      if (!attempt?.queueId || !attempt.result) {
        throw new Error(
          `Outbox event ${event.id} has no completed attendance attempt`,
        );
      }

      await this.persistBatch([this.queuedAttemptFromDatabase(attempt)]);
      const record = this.decodeOutboxRecord(event.payload);
      if (record) {
        await this.attendanceRecordsService.syncCommittedCheckIn(record);
      }
      await this.prisma.attendanceCheckInOutbox.updateMany({
        where: { id: event.id, status: 'processing' },
        data: {
          status: 'processed',
          processedAt: new Date(),
          lastError: null,
        },
      });
    } catch (error) {
      await this.recordOutboxFailure(event, error);
    }
  }

  private async recordOutboxFailure(
    event: { id: number; attempts: number },
    error: unknown,
  ): Promise<void> {
    const attempts = event.attempts + 1;
    const terminal = attempts >= OUTBOX_MAX_ATTEMPTS;
    this.monitoringService?.recordCheckInOutboxRetry();
    if (terminal) {
      this.monitoringService?.recordCheckInOutboxDeadLetter();
    }
    const message = error instanceof Error ? error.message : String(error);
    const backoffMs = Math.min(
      1_000 * 2 ** (attempts - 1),
      OUTBOX_RETRY_CAP_MS,
    );
    await this.prisma.attendanceCheckInOutbox.updateMany({
      where: { id: event.id, status: 'processing' },
      data: {
        attempts,
        status: terminal ? 'failed' : 'pending',
        nextAttemptAt: terminal
          ? new Date()
          : new Date(Date.now() + backoffMs),
        lastError: message.slice(0, 1000),
      },
    });
    if (terminal) {
      this.logger.error(
        `Check-in outbox event ${event.id} moved to DLQ after ${attempts} attempts: ${message}`,
      );
    } else {
      this.logger.warn(
        `Check-in outbox event ${event.id} failed (${attempts}/${OUTBOX_MAX_ATTEMPTS}); retry scheduled: ${message}`,
      );
    }
  }

  private queuedAttemptFromDatabase(
    attempt: AttendanceAttempt,
  ): QueuedAttempt {
    if (!attempt.queueId || !attempt.result) {
      throw new Error('Cannot build queue payload from incomplete attempt');
    }
    const metadata =
      attempt.metadata &&
      typeof attempt.metadata === 'object' &&
      !Array.isArray(attempt.metadata)
        ? (attempt.metadata as Record<string, unknown>)
        : undefined;

    return {
      id: attempt.queueId,
      input: {
        sessionId: attempt.sessionId,
        userId: attempt.userId,
        latitude: Number(attempt.latitude),
        longitude: Number(attempt.longitude),
        accuracy: Number(attempt.accuracy),
        distanceToCenter: Number(attempt.distanceToCenter),
        deviceId: attempt.deviceId,
        isMockLocation: attempt.isMockLocation,
        metadata,
      },
      createdAt: attempt.createdAt.toISOString(),
      result: attempt.result,
      reasons: attempt.reasons,
      ...(attempt.attestation
        ? { attestation: this.decodeAttestation(attempt.attestation, attempt.queueId) }
        : {}),
    };
  }

  private decodeOutboxRecord(value: unknown): DurableCheckInRecord | null {
    if (
      typeof value !== 'object' ||
      value === null ||
      !('record' in value) ||
      value.record === null
    ) {
      return null;
    }
    const raw = value.record;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new Error('Check-in outbox payload has an invalid record');
    }

    const record = raw as Record<string, unknown>;
    const reasons = record.reasons;
    if (
      typeof record.sessionId !== 'number' ||
      !Number.isSafeInteger(record.sessionId) ||
      typeof record.userId !== 'number' ||
      !Number.isSafeInteger(record.userId) ||
      (record.status !== 'present' && record.status !== 'absent') ||
      typeof record.deviceId !== 'string' ||
      !Array.isArray(reasons) ||
      !reasons.every((reason) => typeof reason === 'string') ||
      typeof record.updatedAt !== 'string'
    ) {
      throw new Error('Check-in outbox payload has an invalid record');
    }
    const updatedAt = new Date(record.updatedAt);
    if (!Number.isFinite(updatedAt.getTime())) {
      throw new Error('Check-in outbox payload has an invalid updatedAt');
    }

    return {
      sessionId: record.sessionId as number,
      userId: record.userId as number,
      status: record.status,
      deviceId: record.deviceId,
      checkedInAt:
        typeof record.checkedInAt === 'string'
          ? new Date(record.checkedInAt)
          : null,
      latitude:
        typeof record.latitude === 'number' ? record.latitude : null,
      longitude:
        typeof record.longitude === 'number' ? record.longitude : null,
      accuracy: typeof record.accuracy === 'number' ? record.accuracy : null,
      distanceMeters:
        typeof record.distanceMeters === 'number'
          ? record.distanceMeters
          : null,
      updatedBy:
        typeof record.updatedBy === 'number' ? record.updatedBy : null,
      reasons,
    };
  }

  private async initializeAttemptShardIndex(): Promise<void> {
    if (this.shardIndexInitialized) return;

    await this.redisService.eval(
      INITIALIZE_ATTEMPT_SHARD_INDEX_SCRIPT,
      [
        ATTEMPT_QUEUE_KEY,
        ATTEMPT_PENDING_KEY,
        ...this.attemptQueueShardKeys,
        shardIndexReadyKey(this.workerShards),
      ],
      [String(this.workerShards)],
    );
    this.shardIndexInitialized = true;
  }

  private async flushQueuedAttemptsForShard(shard: number): Promise<void> {
    const owner = randomUUID();
    const lockKey = workerLockKey(shard);
    const acquired = await this.redisService.set(lockKey, owner, {
      ttlSec: WORKER_LOCK_TTL_SECONDS,
      ifNotExists: true,
    });
    if (acquired !== 'OK') return;

    try {
      const ids = await this.redisService.zrangebyscore(
        this.attemptQueueShardKeys[shard],
        '-inf',
        '+inf',
        0,
        ATTEMPT_BATCH_SIZE,
      );
      if (ids.length === 0) return;

      const rawAttempts = await Promise.all(
        ids.map((id) => this.redisService.hget(ATTEMPT_PENDING_KEY, id)),
      );
      const attempts = rawAttempts.map((raw, index) => {
        if (!raw)
          throw new Error(`Queued attempt ${ids[index]} has no payload`);
        return this.decodeQueuedAttempt(raw, ids[index]);
      });

      const sessionIds = [
        ...new Set(attempts.map(({ input }) => input.sessionId)),
      ];
      const existingSessions = await this.prisma.attendanceSession.findMany({
        where: { id: { in: sessionIds } },
        select: { id: true },
      });
      const existingSessionIds = new Set(existingSessions.map(({ id }) => id));
      const orphanedAttempts = attempts.filter(
        ({ input }) => !existingSessionIds.has(input.sessionId),
      );
      if (orphanedAttempts.length > 0) {
        const parkedAt = new Date().toISOString();
        await this.redisService.eval(
          PARK_ORPHANED_ATTEMPTS_SCRIPT,
          [
            ATTEMPT_PENDING_KEY,
            ATTEMPT_QUEUE_KEY,
            ATTEMPT_DEAD_LETTER_KEY,
            ...this.attemptQueueShardKeys,
          ],
          [
            ...orphanedAttempts.flatMap(({ id, input }) => [
              id,
              String(input.sessionId),
              parkedAt,
            ]),
            String(this.workerShards),
          ],
        );
        this.logger.warn(
          `Parked ${orphanedAttempts.length} queued check-in attempt(s) for missing sessions`,
        );
      }

      const persistableAttempts = attempts.filter(({ input }) =>
        existingSessionIds.has(input.sessionId),
      );
      if (persistableAttempts.length === 0) return;

      const flushStartedAt = performance.now();
      try {
        await this.persistBatch(persistableAttempts);
      } finally {
        this.monitoringService?.recordBatchFlushDuration(
          (performance.now() - flushStartedAt) / 1000,
        );
      }
      await this.redisService.eval(
        ACK_ATTEMPTS_SCRIPT,
        [ATTEMPT_QUEUE_KEY, ATTEMPT_PENDING_KEY, ...this.attemptQueueShardKeys],
        [String(this.workerShards), ...persistableAttempts.map(({ id }) => id)],
      );
    } catch (error) {
      this.logger.error(
        `Unable to flush asynchronous check-in shard ${shard}: ${(error as Error).message}`,
        (error as Error).stack,
      );
    } finally {
      try {
        await this.redisService.eval(RELEASE_LOCK_SCRIPT, [lockKey], [owner]);
      } catch (error) {
        this.logger.error(
          `Unable to release asynchronous check-in worker shard ${shard} lock: ${(error as Error).message}`,
          (error as Error).stack,
        );
      }
    }
  }

  private async promoteAbandonedAttempts(): Promise<void> {
    await this.redisService.eval(
      PROMOTE_ABANDONED_SCRIPT,
      [
        ATTEMPT_PENDING_INDEX_KEY,
        ATTEMPT_PENDING_KEY,
        ATTEMPT_QUEUE_KEY,
        ...this.attemptQueueShardKeys,
      ],
      [
        String(Date.now() - ABANDONED_ATTEMPT_MS),
        '100',
        String(Date.now()),
        String(this.workerShards),
      ],
    );
  }

  private decodeQueuedAttempt(raw: string, id: string): QueuedAttempt {
    const wire = JSON.parse(raw) as QueuedAttemptWire;
    if (!wire.result) {
      throw new Error(`Queued attempt ${id} has no final result`);
    }

    const attestationValue = wire.attestationJson ?? wire.attestation;
    const attestation =
      attestationValue === undefined
        ? undefined
        : this.decodeAttestation(attestationValue, id);

    return {
      id: wire.id,
      input: wire.input,
      createdAt: wire.createdAt,
      result: wire.result,
      reasons: this.decodeStringArray(
        wire.reasonsJson ?? wire.reasons ?? [],
        `${id}.reasons`,
      ),
      attestation,
    };
  }

  private decodeStringArray(value: unknown, field: string): string[] {
    const parsed: unknown =
      typeof value === 'string' ? JSON.parse(value) : value;
    if (
      Array.isArray(parsed) &&
      parsed.every((item) => typeof item === 'string')
    ) {
      return parsed;
    }
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      Object.keys(parsed).length === 0
    ) {
      return [];
    }
    throw new Error(`Queued attempt field ${field} is not a string array`);
  }

  private decodeAttestation(value: unknown, id: string): AttestationResult {
    const parsed: unknown =
      typeof value === 'string' ? JSON.parse(value) : value;
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      throw new Error(`Queued attempt ${id} has invalid attestation data`);
    }

    const attestation = parsed as Record<string, unknown>;
    if (
      (attestation.provider !== 'PLAY_INTEGRITY' &&
        attestation.provider !== 'APP_ATTEST') ||
      typeof attestation.verdict !== 'string'
    ) {
      throw new Error(`Queued attempt ${id} has invalid attestation data`);
    }

    return {
      provider: attestation.provider,
      verdict: attestation.verdict,
      reasons: this.decodeStringArray(
        attestation.reasonsJson ?? attestation.reasons ?? [],
        `${id}.attestation.reasons`,
      ),
    };
  }

  private async persistBatch(
    attempts: QueuedAttempt[],
    preloadedAttempts?: Array<
      Pick<AttendanceAttempt, 'id' | 'queueId' | 'sessionId' | 'userId'>
    >,
  ): Promise<void> {
    const devicePairs = new Map<string, QueuedDevice>();
    for (const attempt of attempts) {
      const { userId, deviceId, platform, model } = attempt.input;
      const key = `${userId}:${deviceId}`;
      const lastSeenAt = new Date(attempt.createdAt);
      const existing = devicePairs.get(key);
      if (!existing || lastSeenAt > existing.lastSeenAt) {
        devicePairs.set(key, {
          userId,
          deviceId,
          platform: platform ?? 'unknown',
          model: model ?? null,
          lastSeenAt,
        });
      }
    }
    const deviceUpdateGroups = new Map<string, QueuedDevice[]>();
    for (const device of devicePairs.values()) {
      const groupKey = JSON.stringify([device.platform, device.model]);
      const group = deviceUpdateGroups.get(groupKey) ?? [];
      group.push(device);
      deviceUpdateGroups.set(groupKey, group);
    }
    const needsDeviceLookup = attempts.some((attempt) => Boolean(attempt.attestation));
    const [, devices] = await Promise.all([
      Promise.all(
        [...deviceUpdateGroups.values()].map((devicesInGroup) =>
          this.prisma.registeredDevice.updateMany({
            where: {
              isActive: true,
              OR: devicesInGroup.map(({ userId, deviceId }) => ({
                userId,
                deviceId,
              })),
            },
            data: {
              platform: devicesInGroup[0].platform,
              model: devicesInGroup[0].model,
              lastSeenAt: devicesInGroup.reduce(
                (latest, device) =>
                  device.lastSeenAt > latest ? device.lastSeenAt : latest,
                devicesInGroup[0].lastSeenAt,
              ),
            },
          }),
        ),
      ),
      needsDeviceLookup
        ? this.prisma.registeredDevice.findMany({
            where: {
              isActive: true,
              OR: [...devicePairs.values()].map(({ userId, deviceId }) => ({
                userId,
                deviceId,
              })),
            },
            select: { id: true, userId: true, deviceId: true },
          })
        : Promise.resolve(
            [] as Array<{ id: number; userId: number; deviceId: string }>,
          ),
    ]);
    const registeredDeviceId = new Map(
      devices.map((device) => [
        `${device.userId}:${device.deviceId}`,
        device.id,
      ]),
    );

    let persistedAttempts: Array<
      Pick<AttendanceAttempt, 'id' | 'queueId' | 'sessionId' | 'userId'>
    >;
    if (preloadedAttempts) {
      // Event từ outbox đã có sẵn bản ghi attendance_attempts trong PostgreSQL.
      persistedAttempts = preloadedAttempts;
    } else {
      await this.prisma.attendanceAttempt.createMany({
        data: attempts.map((attempt) => ({
          queueId: attempt.id,
          sessionId: attempt.input.sessionId,
          userId: attempt.input.userId,
          latitude: attempt.input.latitude,
          longitude: attempt.input.longitude,
          accuracy: attempt.input.accuracy,
          distanceToCenter: attempt.input.distanceToCenter,
          deviceId: attempt.input.deviceId,
          isMockLocation: attempt.input.isMockLocation,
          serverTimestamp: new Date(attempt.createdAt),
          createdAt: new Date(attempt.createdAt),
          result: attempt.result,
          reasons: attempt.reasons,
          ...(attempt.input.metadata
            ? {
                metadata:
                  attempt.input.metadata as Prisma.InputJsonValue,
              }
            : {}),
        })),
        skipDuplicates: true,
      });

      persistedAttempts = await this.prisma.attendanceAttempt.findMany({
        where: { queueId: { in: attempts.map((attempt) => attempt.id) } },
        select: { id: true, queueId: true, sessionId: true, userId: true },
      });
    }
    const attemptsByQueueId = new Map(
      persistedAttempts.map((attempt) => [attempt.queueId, attempt]),
    );
    if (attemptsByQueueId.size !== attempts.length) {
      throw new Error('Not all asynchronous check-in attempts were persisted');
    }

    await this.prisma.attendanceHistoryEvent.createMany({
      data: attempts.flatMap((queuedAttempt) => {
        const persisted = attemptsByQueueId.get(queuedAttempt.id)!;
        const result = queuedAttempt.result!;
        const status =
          result === 'APPROVED' || result === 'REVIEW' ? 'present' : null;
        const semanticEvent: AttendanceHistoryEventType =
          result === 'APPROVED'
            ? 'GPS_VALIDATED'
            : result === 'REVIEW'
              ? 'GPS_REVIEW'
              : queuedAttempt.reasons.includes('DUPLICATE_DEVICE') ||
                  queuedAttempt.reasons.includes('DEVICE_BLOCKED') ||
                  queuedAttempt.reasons.includes(
                    'DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT',
                  ) ||
                  queuedAttempt.reasons.includes(
                    'ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN',
                  )
                ? 'DEVICE_REJECTED'
                : queuedAttempt.reasons.includes('TOO_MANY_ATTEMPTS')
                  ? 'ATTEMPT_REJECTED'
                  : 'GPS_REJECTED';
        return [
          {
            sourceKey: `${queuedAttempt.id}:attempt`,
            sessionId: persisted.sessionId,
            userId: persisted.userId,
            actorId: persisted.userId,
            attemptId: persisted.id,
            eventType: 'CHECK_IN_ATTEMPT' as const,
            status,
            attemptResult: result,
            reasons: queuedAttempt.reasons,
          },
          {
            sourceKey: `${queuedAttempt.id}:result`,
            sessionId: persisted.sessionId,
            userId: persisted.userId,
            actorId: persisted.userId,
            attemptId: persisted.id,
            eventType: semanticEvent,
            status,
            attemptResult: result,
            reasons: queuedAttempt.reasons,
          },
        ];
      }),
      skipDuplicates: true,
    });

    const integrityChecks = attempts.flatMap((attempt) => {
      if (!attempt.attestation) return [];
      return [
        {
          sourceKey: `${attempt.id}:integrity`,
          userId: attempt.input.userId,
          registeredDeviceId:
            registeredDeviceId.get(
              `${attempt.input.userId}:${attempt.input.deviceId}`,
            ) ?? null,
          sessionId: attempt.input.sessionId,
          provider: attempt.attestation.provider as
            'PLAY_INTEGRITY' | 'APP_ATTEST',
          verdict: attempt.attestation.verdict,
          reasons: attempt.attestation.reasons.length
            ? attempt.attestation.reasons
            : ['ATTESTATION_OK'],
        },
      ];
    });
    if (integrityChecks.length > 0) {
      await this.prisma.deviceIntegrityCheck.createMany({
        data: integrityChecks,
        skipDuplicates: true,
      });
    }

    await this.prisma.auditLog.createMany({
      data: attempts.flatMap((attempt) => {
        const common = {
          actorUserId: attempt.input.userId,
          entityType: 'attendance_check_in',
          entityId: String(attempt.input.sessionId),
        };
        const resultAction =
          attempt.result === 'REJECTED'
            ? 'CHECK_IN_REJECTED'
            : 'CHECK_IN_RESULT';
        const resultMetadata = {
          status: attempt.result,
          reasons: attempt.reasons,
          distanceMeters: attempt.input.distanceToCenter,
          ...(attempt.input.metadata
            ? { metadata: attempt.input.metadata }
            : {}),
        } as Prisma.InputJsonValue;
        return [
          {
            ...common,
            sourceKey: `${attempt.id}:requested`,
            action: 'CHECK_IN_REQUESTED',
            metadata: {
              latitude: attempt.input.latitude,
              longitude: attempt.input.longitude,
              accuracy: attempt.input.accuracy,
              deviceId: attempt.input.deviceId,
              ...(attempt.input.metadata
                ? { metadata: attempt.input.metadata }
                : {}),
            } as Prisma.InputJsonValue,
          },
          {
            ...common,
            sourceKey: `${attempt.id}:outcome`,
            action: resultAction,
            metadata: resultMetadata,
          },
        ];
      }),
      skipDuplicates: true,
    });
  }
}
