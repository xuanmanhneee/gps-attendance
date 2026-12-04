import { AttendanceRecordsService } from '../attendance-record/attendance-records.service';
import type { AttendanceRecord } from '../attendance-record/attendance-record.model';
import { RedisService } from '../redis/redis.service';
import type { IAttendanceSessionRepository } from './attendance-session.repository';
import { SessionFlushReconcilerService } from './session-flush-reconciler.service';
import { DEFAULT_ATTENDANCE_POLICY } from '../common/policy/policy-loader.service';

describe('SessionFlushReconcilerService', () => {
  it('flushes the durable roster when the Redis scheduler job and buffer are missing', async () => {
    const now = new Date('2026-12-10T12:00:00.000Z');
    const roster: AttendanceRecord[] = [
      {
        sessionId: 31,
        userId: 7,
        status: 'absent',
        deviceId: null,
        checkedInAt: null,
        latitude: null,
        longitude: null,
        accuracy: null,
        distanceMeters: null,
        updateBy: null,
        updatedAt: new Date('2026-12-01T10:00:00.000Z'),
      },
      {
        sessionId: 31,
        userId: 8,
        status: 'absent',
        deviceId: null,
        checkedInAt: null,
        latitude: null,
        longitude: null,
        accuracy: null,
        distanceMeters: null,
        updateBy: null,
        updatedAt: new Date('2026-12-01T10:00:00.000Z'),
      },
    ];
    const sessionRepository = {
      findUnfinalizedSessionsDueForFlush: jest.fn().mockResolvedValue([31]),
    } as unknown as IAttendanceSessionRepository;
    const buffer = {
      beginSessionFlush: jest.fn().mockResolvedValue([]),
      completeSessionFlush: jest.fn().mockResolvedValue(undefined),
    };
    const recordRepository = {
      findBySession: jest.fn().mockResolvedValue(roster),
      upsertRecordsAndFinalize: jest.fn().mockResolvedValue(undefined),
    };
    const recordsService = new AttendanceRecordsService(
      recordRepository as never,
      { create: () => ({}) } as never,
      buffer as never,
      {} as never,
    );
    const redisService = {
      set: jest.fn().mockResolvedValue('OK'),
      eval: jest.fn().mockResolvedValue(1),
    } as unknown as RedisService;
    const reviewWindowMs = 36 * 60 * 60 * 1000;
    const reconciler = new SessionFlushReconcilerService(
      sessionRepository,
      recordsService,
      redisService,
      {
        policy: {
          ...DEFAULT_ATTENDANCE_POLICY,
          reviewResolution: { windowMs: reviewWindowMs },
        },
      } as never,
    );

    await expect(reconciler.reconcileDueSessions(now)).resolves.toBe(1);

    expect(
      sessionRepository.findUnfinalizedSessionsDueForFlush,
    ).toHaveBeenCalledWith(
      new Date(now.getTime() - reviewWindowMs - 120_000),
      50,
    );
    expect(recordRepository.upsertRecordsAndFinalize).toHaveBeenCalledWith(
      31,
      roster.map(({ updatedAt: _updatedAt, ...record }) => record),
    );
    expect(buffer.completeSessionFlush).toHaveBeenCalledWith(31);
    expect(redisService.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('DEL', KEYS[1])"),
      ['attendance:flush-reconciler:lease'],
      [expect.any(String)],
    );
  });

  it('does not query or flush when another replica owns the lease', async () => {
    const sessionRepository = {
      findUnfinalizedSessionsDueForFlush: jest.fn(),
    } as unknown as IAttendanceSessionRepository;
    const recordsService = {
      flushSession: jest.fn(),
    } as unknown as AttendanceRecordsService;
    const redisService = {
      set: jest.fn().mockResolvedValue(null),
      eval: jest.fn(),
    } as unknown as RedisService;
    const reconciler = new SessionFlushReconcilerService(
      sessionRepository,
      recordsService,
      redisService,
    );

    await expect(reconciler.reconcileDueSessions()).resolves.toBe(0);
    expect(
      sessionRepository.findUnfinalizedSessionsDueForFlush,
    ).not.toHaveBeenCalled();
    expect(recordsService.flushSession).not.toHaveBeenCalled();
  });
});
