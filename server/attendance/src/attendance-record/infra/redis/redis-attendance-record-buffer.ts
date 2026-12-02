// infra/redis/redis-attendance-record.buffer.ts
import { Injectable, OnModuleInit } from '@nestjs/common';

import {
  AttendanceRecord,
  MarkPresentInput,
} from '../../attendance-record.model';
import {
  IAttendanceRecordBuffer,
  MarkPresentResult,
  OverrideAttendanceStatusResult,
  RequestReviewResult,
  ResolveReviewResult,
} from '../../attendance-record.buffer';
import { RedisService } from '../../../redis/redis.service'; // chỉnh path đúng theo project

const keyFor = (sessionId: number) => `attendance:buffer:${sessionId}`;
const versionKeyFor = (sessionId: number) =>
  `attendance:buffer-version:${sessionId}`;
const flushingKeyFor = (sessionId: number) =>
  `attendance:buffer-flushing:${sessionId}`;
const deviceKeyFor = (sessionId: number, deviceId: string) =>
  `attendance:device:${sessionId}:${deviceId}`;
const OPEN_BUFFERS_KEY = 'attendance:open-buffers';

// Kiểm tra record và giữ device trong cùng một thao tác Redis. Hai request
// đồng thời không thể cùng ghi present hoặc dùng chung một device.
const MARK_PRESENT_SCRIPT = `
if redis.call('EXISTS', KEYS[3]) == 1 then return 4 end
local existing = redis.call('HGET', KEYS[1], ARGV[1])
if not existing then return 0 end
local rec = cjson.decode(existing)
if rec.status == 'present' then return 1 end
if rec.status ~= 'absent' or (rec.updateBy ~= nil and rec.updateBy ~= cjson.null) then return 5 end
if ARGV[4] == 'REVIEW' then
  redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
  redis.call('INCR', KEYS[4])
  return 6
end
if redis.call('EXISTS', KEYS[2]) == 1 then return 2 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[3])
redis.call('INCR', KEYS[4])
return 3
`;

const REQUEST_REVIEW_SCRIPT = `
if redis.call('EXISTS', KEYS[2]) == 1 then return 4 end
local existing = redis.call('HGET', KEYS[1], ARGV[1])
if not existing then return 0 end
local rec = cjson.decode(existing)
if rec.updateBy ~= nil and rec.updateBy ~= cjson.null then return 1 end
if rec.status ~= 'absent' or rec.reasons == nil or #rec.reasons == 0 then return 2 end
rec.reviewRequested = true
if ARGV[2] == '' then rec.note = nil else rec.note = ARGV[2] end
rec.updatedAt = ARGV[3]
redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(rec))
redis.call('INCR', KEYS[3])
return 3
`;

const RESOLVE_REVIEW_SCRIPT = `
if redis.call('EXISTS', KEYS[2]) == 1 then return {4} end
local existing = redis.call('HGET', KEYS[1], ARGV[1])
if not existing then return {0} end
local rec = cjson.decode(existing)
if rec.updateBy ~= nil and rec.updateBy ~= cjson.null then return {1} end
if rec.status ~= 'absent' or rec.reviewRequested ~= true then return {2} end
local previousStatus = rec.status
if ARGV[2] == 'approve' then rec.status = 'present' else rec.status = 'absent' end
rec.updateBy = tonumber(ARGV[3])
rec.updatedAt = ARGV[4]
redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(rec))
redis.call('INCR', KEYS[3])
return {3, previousStatus, cjson.encode(rec)}
`;

const OVERRIDE_STATUS_SCRIPT = `
if redis.call('EXISTS', KEYS[2]) == 1 then return {2} end
local existing = redis.call('HGET', KEYS[1], ARGV[1])
if not existing then return {0} end
local rec = cjson.decode(existing)
local previousStatus = rec.status
rec.status = ARGV[2]
rec.updateBy = tonumber(ARGV[3])
rec.updatedAt = ARGV[4]
local updated = cjson.encode(rec)
redis.call('HSET', KEYS[1], ARGV[1], updated)
redis.call('INCR', KEYS[3])
return {1, existing, updated, previousStatus}
`;

const BEGIN_SESSION_FLUSH_SCRIPT = `
redis.call('SET', KEYS[2], '1')
return redis.call('HVALS', KEYS[1])
`;

const COMPLETE_SESSION_FLUSH_SCRIPT = `
redis.call('SREM', KEYS[3], ARGV[1])
return redis.call('DEL', KEYS[1], KEYS[2], KEYS[4])
`;

const INSERT_RECORDS_IF_ABSENT_SCRIPT = `
redis.call('SADD', KEYS[2], ARGV[1])
local inserted = 0
for i = 2, #ARGV, 2 do
  inserted = inserted + redis.call('HSETNX', KEYS[1], ARGV[i], ARGV[i + 1])
end
if inserted > 0 then
  redis.call('INCRBY', KEYS[3], inserted)
end
return inserted
`;

const FIND_BY_USER_SCRIPT = `
local result = {}
for i, key in ipairs(KEYS) do
  result[i] = redis.call('HGET', key, ARGV[1]) or ''
end
return result
`;

const INSERT_BATCH_SIZE = 500;

@Injectable()
export class RedisAttendanceRecordBuffer
  implements IAttendanceRecordBuffer, OnModuleInit
{
  constructor(private readonly redisService: RedisService) {}

  async onModuleInit(): Promise<void> {
    let cursor = '0';
    do {
      const [next, keys] = await this.redisService.scan(
        cursor,
        'attendance:buffer:[0-9]*',
        1000,
      );
      cursor = next;
      const sessionIds = keys.map((key) =>
        key.slice('attendance:buffer:'.length),
      );
      if (sessionIds.length > 0) {
        await this.redisService.sadd(OPEN_BUFFERS_KEY, ...sessionIds);
      }
    } while (cursor !== '0');
  }

  async getRecord(
    sessionId: number,
    userId: number,
  ): Promise<AttendanceRecord | null> {
    const raw = await this.redisService.hget(keyFor(sessionId), String(userId));
    return raw ? this.deserialize(raw) : null;
  }

  async getVersion(sessionId: number): Promise<number> {
    const raw = await this.redisService.get(versionKeyFor(sessionId));
    if (raw === null) return 0;
    const version = Number(raw);
    if (!Number.isSafeInteger(version) || version < 0) {
      throw new Error(`Invalid live attendance buffer version: ${raw}`);
    }
    return version;
  }

  async findByUser(userId: number): Promise<AttendanceRecord[]> {
    const sessionIds = await this.redisService.smembers(OPEN_BUFFERS_KEY);
    if (sessionIds.length === 0) return [];
    const result = await this.redisService.eval(
      FIND_BY_USER_SCRIPT,
      sessionIds.map((sessionId) => keyFor(Number(sessionId))),
      [String(userId)],
    );
    if (!Array.isArray(result)) {
      throw new Error(`Unexpected find-by-user result: ${String(result)}`);
    }
    return result
      .map(String)
      .filter((raw) => raw !== '')
      .map((raw) => this.deserialize(raw));
  }

  async findBySession(sessionId: number): Promise<AttendanceRecord[]> {
    const all = await this.redisService.hgetall(keyFor(sessionId));
    return Object.values(all).map((raw) => this.deserialize(raw));
  }

  async upsertRecord(
    record: Omit<AttendanceRecord, 'updatedAt'>,
  ): Promise<void> {
    const full: AttendanceRecord = { ...record, updatedAt: new Date() };
    await this.redisService.eval(
      `redis.call('HSET', KEYS[1], ARGV[1], ARGV[2]); return redis.call('INCR', KEYS[2])`,
      [keyFor(record.sessionId), versionKeyFor(record.sessionId)],
      [String(record.userId), JSON.stringify(full)],
    );
    await this.redisService.sadd(OPEN_BUFFERS_KEY, String(record.sessionId));
  }

  async insertRecordIfAbsent(
    record: Omit<AttendanceRecord, 'updatedAt'>,
  ): Promise<void> {
    const full: AttendanceRecord = { ...record, updatedAt: new Date() };
    await this.insertRecordsIfAbsent([record]);
  }

  async insertRecordsIfAbsent(
    records: Omit<AttendanceRecord, 'updatedAt'>[],
  ): Promise<void> {
    if (records.length === 0) return;
    const updatedAt = new Date();
    const bySession = new Map<number, string[]>();
    for (const record of records) {
      const args = bySession.get(record.sessionId) ?? [];
      args.push(
        String(record.userId),
        JSON.stringify({ ...record, updatedAt }),
      );
      bySession.set(record.sessionId, args);
    }

    for (const [sessionId, args] of bySession) {
      for (let index = 0; index < args.length; index += INSERT_BATCH_SIZE * 2) {
        await this.redisService.eval(
          INSERT_RECORDS_IF_ABSENT_SCRIPT,
          [keyFor(sessionId), OPEN_BUFFERS_KEY, versionKeyFor(sessionId)],
          [String(sessionId), ...args.slice(index, index + INSERT_BATCH_SIZE * 2)],
        );
      }
    }
  }

  async tryMarkPresentAndClaimDevice(
    input: MarkPresentInput,
    deviceId: string,
    deviceTtlSeconds: number,
  ): Promise<MarkPresentResult> {
    const record: AttendanceRecord = {
      sessionId: input.sessionId,
      userId: input.userId,
      status: input.validationStatus !== 'REVIEW' ? 'present' : 'absent',
      deviceId: input.deviceId ?? deviceId,
      checkedInAt:
        input.validationStatus !== 'REVIEW' ? input.checkedInAt : null,
      latitude:
        input.validationStatus !== 'REVIEW' ? input.latitude : null,
      longitude:
        input.validationStatus !== 'REVIEW' ? input.longitude : null,
      accuracy:
        input.validationStatus !== 'REVIEW' ? input.accuracy : null,
      distanceMeters:
        input.validationStatus !== 'REVIEW'
          ? (input.distanceMeters ?? null)
          : null,
      updateBy:
        input.validationStatus !== 'REVIEW' ? input.updateBy : null,
      updatedAt: new Date(),
      ...(input.validationStatus === 'REVIEW'
        ? { reasons: input.reasons }
        : {}),
    };
    const result = await this.redisService.eval(
      MARK_PRESENT_SCRIPT,
      [
        keyFor(input.sessionId),
        deviceKeyFor(input.sessionId, deviceId),
        flushingKeyFor(input.sessionId),
        versionKeyFor(input.sessionId),
      ],
      [
        String(input.userId),
        JSON.stringify(record),
        String(deviceTtlSeconds),
        input.validationStatus ?? 'VALID',
      ],
    );

    switch (result) {
      case 0:
        return 'record-missing';
      case 1:
        return 'already-present';
      case 2:
        return 'device-used';
      case 3:
        return 'present';
      case 4:
        return 'session-flushing';
      case 5:
        return 'locked';
      case 6:
        return 'review';
      default:
        throw new Error(`Unexpected check-in commit result: ${String(result)}`);
    }
  }

  async requestReview(
    sessionId: number,
    userId: number,
    note?: string,
  ): Promise<RequestReviewResult> {
    const result = await this.redisService.eval(
      REQUEST_REVIEW_SCRIPT,
      [keyFor(sessionId), flushingKeyFor(sessionId), versionKeyFor(sessionId)],
      [String(userId), note ?? '', new Date().toISOString()],
    );

    const results: RequestReviewResult[] = [
      'record-missing',
      'locked',
      'not-eligible',
      'requested',
      'session-flushing',
    ];
    const mapped = results[Number(result)];
    if (!mapped)
      throw new Error(`Unexpected review request result: ${String(result)}`);
    return mapped;
  }

  async resolveReview(
    sessionId: number,
    userId: number,
    decision: 'approve' | 'reject',
    resolverId: number,
  ): Promise<ResolveReviewResult> {
    const result = await this.redisService.eval(
      RESOLVE_REVIEW_SCRIPT,
      [keyFor(sessionId), flushingKeyFor(sessionId), versionKeyFor(sessionId)],
      [String(userId), decision, String(resolverId), new Date().toISOString()],
    );
    if (!Array.isArray(result)) {
      throw new Error(`Unexpected review resolution result: ${String(result)}`);
    }
    const code = Number(result[0]);
    if (code === 3) {
      return {
        status: 'resolved',
        previousStatus: String(result[1]) as AttendanceRecord['status'],
        record: this.deserialize(String(result[2])),
      };
    }
    const failures = [
      'record-missing',
      'locked',
      'not-requested',
      '',
      'session-flushing',
    ] as const;
    const status = failures[code];
    if (!status)
      throw new Error(`Unexpected review resolution result: ${String(result)}`);
    return { status };
  }

  async overrideStatus(
    sessionId: number,
    userId: number,
    status: AttendanceRecord['status'],
    actorId: number,
  ): Promise<OverrideAttendanceStatusResult> {
    const result = await this.redisService.eval(
      OVERRIDE_STATUS_SCRIPT,
      [keyFor(sessionId), flushingKeyFor(sessionId), versionKeyFor(sessionId)],
      [String(userId), status, String(actorId), new Date().toISOString()],
    );
    if (!Array.isArray(result)) {
      throw new Error(`Unexpected status override result: ${String(result)}`);
    }

    switch (Number(result[0])) {
      case 0:
        return { status: 'record-missing' };
      case 1:
        return {
          status: 'updated',
          previousStatus: String(result[3]) as AttendanceRecord['status'],
          record: this.deserialize(String(result[2])),
        };
      case 2:
        return { status: 'session-flushing' };
      default:
        throw new Error(`Unexpected status override result: ${String(result)}`);
    }
  }

  async beginSessionFlush(sessionId: number): Promise<AttendanceRecord[]> {
    const result = await this.redisService.eval(
      BEGIN_SESSION_FLUSH_SCRIPT,
      [keyFor(sessionId), flushingKeyFor(sessionId)],
      [],
    );
    if (!Array.isArray(result)) {
      throw new Error(`Unexpected session flush result: ${String(result)}`);
    }

    return result.map((raw) => this.deserialize(String(raw)));
  }

  async completeSessionFlush(sessionId: number): Promise<void> {
    await this.redisService.eval(
      COMPLETE_SESSION_FLUSH_SCRIPT,
      [
        keyFor(sessionId),
        flushingKeyFor(sessionId),
        OPEN_BUFFERS_KEY,
        versionKeyFor(sessionId),
      ],
      [String(sessionId)],
    );
  }

  async clearSession(sessionId: number): Promise<void> {
    await this.completeSessionFlush(sessionId);
  }

  private deserialize(raw: string): AttendanceRecord {
    const parsed = JSON.parse(raw);
    return {
      ...parsed,
      // JSON.stringify biến Date thành string ISO — parse lại để giữ
      // đúng kiểu Date như AttendanceRecord yêu cầu.
      checkedInAt: parsed.checkedInAt ? new Date(parsed.checkedInAt) : null,
      updatedAt: new Date(parsed.updatedAt),
    };
  }
}
