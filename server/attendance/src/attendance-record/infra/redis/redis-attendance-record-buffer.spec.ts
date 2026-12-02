import { RedisService } from '../../../redis/redis.service';
import { RedisAttendanceRecordBuffer } from './redis-attendance-record-buffer';

const markPresentInput = {
  sessionId: 4,
  userId: 9,
  checkedInAt: new Date('2026-01-01T00:00:01.000Z'),
  latitude: 10,
  longitude: 106,
  accuracy: 5,
  updateBy: 9,
  validationStatus: 'VALID' as const,
};

describe('RedisAttendanceRecordBuffer session flush', () => {
  it('reads the Redis buffer version as a number', async () => {
    const redisService = {
      get: jest.fn().mockResolvedValue('42'),
    } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    await expect(buffer.getVersion(4)).resolves.toBe(42);
  });

  it.each([
    [5, 'locked'],
    [6, 'review'],
  ] as const)(
    'maps atomic check-in result %s to %s',
    async (code, expected) => {
      const redisService = {
        eval: jest.fn().mockResolvedValue(code),
      } as unknown as RedisService;
      const buffer = new RedisAttendanceRecordBuffer(redisService);

      await expect(
        buffer.tryMarkPresentAndClaimDevice(
          {
            ...markPresentInput,
            validationStatus: 'REVIEW',
            reasons: ['LOW_CONFIDENCE_SCORE'],
          },
          'device-9',
          3600,
        ),
      ).resolves.toBe(expected);

      expect(redisService.eval).toHaveBeenCalledWith(
        expect.stringContaining('rec.updateBy ~= cjson.null'),
        expect.arrayContaining(['attendance:buffer-version:4']),
        expect.arrayContaining(['REVIEW']),
      );
    },
  );

  it('checks the flush lock in the same Lua commit and maps the locked result', async () => {
    const redisService = {
      eval: jest.fn().mockResolvedValue(4),
    } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    await expect(
      buffer.tryMarkPresentAndClaimDevice(markPresentInput, 'device-9', 3600),
    ).resolves.toBe('session-flushing');

    expect(redisService.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('EXISTS', KEYS[3])"),
      [
        'attendance:buffer:4',
        'attendance:device:4:device-9',
        'attendance:buffer-flushing:4',
        'attendance:buffer-version:4',
      ],
      expect.any(Array),
    );
  });

  it('sets the flush lock and reads the snapshot in one Lua operation', async () => {
    const raw = JSON.stringify({
      ...markPresentInput,
      status: 'present',
      updatedAt: new Date('2026-01-01T00:00:02.000Z'),
    });
    const redisService = {
      eval: jest.fn().mockResolvedValue([raw]),
    } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    const snapshot = await buffer.beginSessionFlush(4);

    expect(redisService.eval).toHaveBeenCalledWith(
      expect.stringContaining("return redis.call('HVALS', KEYS[1])"),
      ['attendance:buffer:4', 'attendance:buffer-flushing:4'],
      [],
    );
    expect(snapshot).toHaveLength(1);
    expect(snapshot[0]).toMatchObject({ sessionId: 4, userId: 9 });
    expect(snapshot[0].checkedInAt).toBeInstanceOf(Date);
    expect(snapshot[0].updatedAt).toBeInstanceOf(Date);
  });

  it('updates a buffered status and actor atomically unless flush has started', async () => {
    const previous = JSON.stringify({
      sessionId: 4,
      userId: 9,
      status: 'absent',
      deviceId: null,
      checkedInAt: null,
      latitude: null,
      longitude: null,
      accuracy: null,
      distanceMeters: null,
      updateBy: null,
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const updated = JSON.stringify({
      sessionId: 4,
      userId: 9,
      status: 'late',
      deviceId: null,
      checkedInAt: null,
      latitude: null,
      longitude: null,
      accuracy: null,
      distanceMeters: null,
      updateBy: 22,
      updatedAt: '2026-01-01T00:00:01.000Z',
    });
    const redisService = {
      eval: jest.fn().mockResolvedValue([1, previous, updated, 'absent']),
    } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    await expect(buffer.overrideStatus(4, 9, 'late', 22)).resolves.toMatchObject({
      status: 'updated',
      previousStatus: 'absent',
      record: { status: 'late', updateBy: 22 },
    });
    expect(redisService.eval).toHaveBeenCalledWith(
      expect.stringContaining("if redis.call('EXISTS', KEYS[2]) == 1"),
      [
        'attendance:buffer:4',
        'attendance:buffer-flushing:4',
        'attendance:buffer-version:4',
      ],
      ['9', 'late', '22', expect.any(String)],
    );
  });

  it('deletes the buffer and flush lock together after durable persistence', async () => {
    const redisService = {
      eval: jest.fn().mockResolvedValue(2),
    } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    await buffer.completeSessionFlush(4);

    expect(redisService.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('DEL', KEYS[1], KEYS[2], KEYS[4])"),
      [
        'attendance:buffer:4',
        'attendance:buffer-flushing:4',
        'attendance:open-buffers',
        'attendance:buffer-version:4',
      ],
      ['4'],
    );
  });

  it('initializes roster records in a single Lua batch and indexes the open buffer', async () => {
    const redisService = {
      eval: jest.fn().mockResolvedValue(0),
    } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    await buffer.insertRecordsIfAbsent([
      {
        sessionId: 4,
        userId: 9,
        status: 'absent',
        deviceId: null,
        checkedInAt: null,
        latitude: null,
        longitude: null,
        accuracy: null,
        distanceMeters: null,
        updateBy: null,
      },
      {
        sessionId: 4,
        userId: 10,
        status: 'absent',
        deviceId: null,
        checkedInAt: null,
        latitude: null,
        longitude: null,
        accuracy: null,
        distanceMeters: null,
        updateBy: null,
      },
    ]);

    expect(redisService.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('HSETNX'"),
      [
        'attendance:buffer:4',
        'attendance:open-buffers',
        'attendance:buffer-version:4',
      ],
      expect.arrayContaining(['4', '9', '10']),
    );
  });
});
