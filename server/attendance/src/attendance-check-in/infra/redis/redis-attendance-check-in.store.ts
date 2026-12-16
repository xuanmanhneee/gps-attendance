import { randomUUID } from 'node:crypto';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import type {
  AttendanceAttemptResult,
  AttendanceHistoryEventType,
  Prisma,
} from '@prisma/client';

import { PrismaService } from '../../../common/database/prisma.service';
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
import { shouldRunBackgroundWorkers } from '../../../app-role';

const ATTEMPT_QUEUE_KEY = 'attendance:attempts:queue';
const ATTEMPT_PENDING_KEY = 'attendance:attempts:pending';
const ATTEMPT_PENDING_INDEX_KEY = 'attendance:attempts:pending-index';
const ATTEMPT_DEAD_LETTER_KEY = 'attendance:attempts:dead-letter';
const DEVICE_TTL_SECONDS = 86_400;
const ATTEMPT_WINDOW_MS = 120_000;
const ATTEMPT_BATCH_SIZE = 250;
const ABANDONED_ATTEMPT_MS = 300_000;
const WORKER_LOCK_TTL_SECONDS = 60;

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

  constructor(
    private readonly redisService: RedisService,
    private readonly prisma: PrismaService,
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
  ): Promise<{ id: string; count: number }> {
    const id = randomUUID();
    const now = Date.now();
    const raw = await this.redisService.eval(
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

  async completeAttempt(
    id: string,
    result: AttendanceAttemptResult,
    reasons: string[],
  ): Promise<void> {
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
        String(Date.now()),
        String(this.workerShards),
      ],
    );
    if (Number(completed) !== 1) {
      throw new Error(`Unable to finalize queued check-in attempt ${id}`);
    }
  }

  async setAttestationResult(
    id: string,
    input: AttestationResult,
  ): Promise<void> {
    const updated = await this.redisService.eval(
      SET_ATTESTATION_SCRIPT,
      [ATTEMPT_PENDING_KEY],
      [id, JSON.stringify(input)],
    );
    if (Number(updated) !== 1) {
      throw new Error(`Unable to attach attestation to check-in attempt ${id}`);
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

  private async persistBatch(attempts: QueuedAttempt[]): Promise<void> {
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
    await Promise.all(
      [...deviceUpdateGroups.values()].map((devices) =>
        this.prisma.registeredDevice.updateMany({
          where: {
            isActive: true,
            OR: devices.map(({ userId, deviceId }) => ({ userId, deviceId })),
          },
          data: {
            platform: devices[0].platform,
            model: devices[0].model,
            lastSeenAt: devices.reduce(
              (latest, device) =>
                device.lastSeenAt > latest ? device.lastSeenAt : latest,
              devices[0].lastSeenAt,
            ),
          },
        }),
      ),
    );

    const devices = await this.prisma.registeredDevice.findMany({
      where: {
        isActive: true,
        OR: [...devicePairs.values()].map(({ userId, deviceId }) => ({
          userId,
          deviceId,
        })),
      },
      select: { id: true, userId: true, deviceId: true },
    });
    const registeredDeviceId = new Map(
      devices.map((device) => [
        `${device.userId}:${device.deviceId}`,
        device.id,
      ]),
    );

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

    const persistedAttempts = await this.prisma.attendanceAttempt.findMany({
      where: { queueId: { in: attempts.map((attempt) => attempt.id) } },
      select: { id: true, queueId: true, sessionId: true, userId: true },
    });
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
