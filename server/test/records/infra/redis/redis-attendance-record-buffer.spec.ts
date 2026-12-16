import { RedisAttendanceCheckInDeviceUsageRepository } from '../../../../src/check-in/infra/redis/redis-attendance-checkin-device-usage.repository';
import Redis from 'ioredis';
import { RedisService } from '../../../../src/redis/redis.service';
import { RedisAttendanceRecordBuffer } from '../../../../src/records/infra/redis/redis-attendance-record-buffer';

const markPresentInput = {
  sessionId: 4,
  userId: 9,
  checkedInAt: new Date('2026-01-01T00:00:01.000Z'),
  latitude: 10,
  longitude: 106,
  accuracy: 5,
  updateBy: 9,
};

const testUrl = process.env.REDIS_BUFFER_TEST_URL;
const testWithRedis = testUrl ? it : it.skip;

testWithRedis(
  'Lua chặn flush dở dang, giữ VALID khi retry và bỏ qua criteria cũ sau khi chốt',
  async () => {
    const client = new Redis(testUrl!);
    const buffer = new RedisAttendanceRecordBuffer(new RedisService(client));
    const criteria = 'attendance:session:4:criteria';
    const flag = 'attendance:session:4:roster-initialized';
    const record = {
      ...markPresentInput,
      status: 'absent' as const,
      checkedInAt: null,
      updateBy: null,
    };
    try {
      if (await client.dbsize())
        throw new Error('Redis test database phải trống');
      await client.set(criteria, '{}');
      try {
        await buffer.insertRecordsIfAbsent([record]);
        await expect(buffer.beginSessionFlush(4)).rejects.toThrow('roster');
        await client.set('attendance:session:4:closed', '1');
        expect(
          await buffer.tryMarkPresentAndClaimDevice(
            markPresentInput,
            'test',
            60,
          ),
        ).toBe('session-flushing');
        await client.del('attendance:session:4:closed');
        expect(
          await buffer.tryMarkPresentAndClaimDevice(
            { ...markPresentInput, closeAt: new Date(Date.now() - 1000) },
            'test',
            60,
          ),
        ).toBe('session-flushing');
        expect(await client.exists('attendance:device:4:test')).toBe(0);
        expect(
          await buffer.tryMarkPresentAndClaimDevice(
            markPresentInput,
            'test',
            60,
          ),
        ).toBe('present');
        await buffer.insertRecordsIfAbsent([record]);
        await client.set(flag, '1');
        expect(await buffer.beginSessionFlush(4)).toMatchObject([
          { userId: 9, status: 'present' },
        ]);
        await buffer.completeSessionFlush(4);
        expect(await client.exists(criteria, flag)).toBe(0);
        await buffer.insertRecordsIfAbsent([record]);
        expect(await buffer.findBySession(4)).toEqual([]);
        expect(await client.smembers('attendance:open-buffers')).toEqual([]);
      } finally {
        await buffer.clearSession(4);
        await client.del(
          criteria,
          flag,
          'attendance:session:4:closed',
          'attendance:device:4:test',
        );
      }
    } finally {
      await client.quit();
    }
  },
);

testWithRedis(
  'duyệt và điểm danh tranh cùng máy, giữ giới hạn khi hết TTL hoặc khởi động lại',
  async () => {
    const client = new Redis(testUrl!);
    const store = new RedisAttendanceRecordBuffer(new RedisService(client));
    const device = { fingerprint: 'test', reviewId: 'r' };
    const mark = (id: number) =>
      store.tryMarkPresentAndClaimDevice(
        { ...markPresentInput, userId: id, updateBy: id },
        'test',
        60,
      );
    const review = (id: number) =>
      store.resolveReviewRecord(4, id, 'approve', 99, new Date(), device);
    try {
      if (await client.dbsize()) throw new Error('Cần Redis test riêng');
      try {
        for (const userId of [9, 10, 11]) {
          await store.upsertRecord({
            ...markPresentInput,
            userId,
            status: 'absent',
            checkedInAt: null,
            updateBy: null,
          });
          await client.hset(
            'attendance:review:4',
            String(userId),
            JSON.stringify({ device }),
          );
        }
        const [a, b, c] = await Promise.all([review(9), mark(10), review(11)]);
        expect(
          [a.status, b, c.status].filter((s) => s === 'device-used'),
        ).toHaveLength(2);
        const usage = new RedisAttendanceCheckInDeviceUsageRepository(
          new RedisService(client),
        );
        const winner = Number(await client.get('attendance:device:4:test'));
        expect(await usage.isUsed(4, 'test', winner)).toBe(false);
        expect(await usage.isUsed(4, 'test', winner + 1)).toBe(true);
        await client.del('attendance:device:4:test');
        expect(await usage.isUsed(4, 'test', winner)).toBe(false);
        expect(
          await new RedisAttendanceCheckInDeviceUsageRepository(
            new RedisService(client),
          ).isUsed(4, 'test'),
        ).toBe(true);
        const records = await store.findBySession(4);
        expect(records).toHaveLength(3);
        expect(records.filter((r) => r.status === 'present')).toHaveLength(1);
        const restarted = new RedisAttendanceRecordBuffer(
          new RedisService(client),
        );
        const absent = records.find((r) => r.status === 'absent')!;
        expect(
          await restarted.tryMarkPresentAndClaimDevice(
            { ...markPresentInput, userId: absent.userId },
            'test',
            60,
          ),
        ).toBe('device-used');
        expect(await store.beginSessionFlush(4)).toHaveLength(3);
      } finally {
        await store.clearSession(4);
        await client.del('attendance:review:4', 'attendance:device:4:test');
      }
    } finally {
      await client.quit();
    }
  },
);

describe('RedisAttendanceRecordBuffer session flush', () => {
  it('không đọc hoặc ghi key review khi commit check-in VALID', async () => {
    const redisService = {
      eval: jest.fn().mockResolvedValue(3),
    } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    await expect(
      buffer.tryMarkPresentAndClaimDevice(markPresentInput, 'device-9', 3600),
    ).resolves.toBe('present');

    expect(redisService.eval).toHaveBeenCalledWith(
      expect.not.stringContaining('attendance:review'),
      [
        'attendance:buffer:4',
        'attendance:device:4:device-9',
        'attendance:buffer-flushing:4',
        'attendance:session:4:closed',
      ],
      expect.any(Array),
    );
  });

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
        'attendance:session:4:closed',
      ],
      expect.any(Array),
    );
  });

  it('resolve record không truy cập candidate storage', async () => {
    const record = JSON.stringify({
      sessionId: 4,
      userId: 9,
      status: 'present',
      checkedInAt: '2026-01-01T00:00:01.000Z',
      latitude: null,
      longitude: null,
      accuracy: null,
      updateBy: 99,
      updatedAt: '2026-01-01T00:00:02.000Z',
    });
    const redisService = {
      eval: jest.fn().mockResolvedValue([3, 'absent', record]),
    } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    await expect(
      buffer.resolveReviewRecord(
        4,
        9,
        'approve',
        99,
        new Date('2026-01-01T00:00:01.000Z'),
      ),
    ).resolves.toMatchObject({
      status: 'resolved',
      record: { status: 'present', updateBy: 99 },
    });
    expect(redisService.eval).toHaveBeenCalledWith(
      expect.not.stringContaining('attendance:review'),
      ['attendance:buffer:4', 'attendance:buffer-flushing:4'],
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
      [
        'attendance:buffer:4',
        'attendance:buffer-flushing:4',
        'attendance:session:4:criteria',
        'attendance:session:4:roster-initialized',
      ],
      [],
    );
    expect(snapshot).toHaveLength(1);
    expect(snapshot[0]).toMatchObject({ sessionId: 4, userId: 9 });
    expect(snapshot[0].checkedInAt).toBeInstanceOf(Date);
    expect(snapshot[0].updatedAt).toBeInstanceOf(Date);
  });

  it('không lấy snapshot dở dang khi còn criteria chờ retry', async () => {
    const redis = { eval: jest.fn().mockResolvedValue(null) };
    const buffer = new RedisAttendanceRecordBuffer(
      redis as unknown as RedisService,
    );
    await expect(buffer.beginSessionFlush(4)).rejects.toThrow('roster');
  });

  it('normalizes the legacy updateBy=0 sentinel before flushing to Postgres', async () => {
    const raw = JSON.stringify({
      ...markPresentInput,
      status: 'present',
      updateBy: 0,
      updatedAt: new Date('2026-01-01T00:00:02.000Z'),
    });
    const redisService = {
      eval: jest.fn().mockResolvedValue([raw]),
    } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    await expect(buffer.beginSessionFlush(4)).resolves.toMatchObject([
      { updateBy: null },
    ]);
  });

  it('clears the buffer, lock and roster keys after persistence', async () => {
    const redisService = {
      eval: jest.fn().mockResolvedValue(2),
    } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    await buffer.completeSessionFlush(4);

    expect(redisService.eval).toHaveBeenCalledWith(
      expect.stringContaining(
        "redis.call('DEL', KEYS[1], KEYS[2], KEYS[4], KEYS[5])",
      ),
      [
        'attendance:buffer:4',
        'attendance:buffer-flushing:4',
        'attendance:open-buffers',
        'attendance:session:4:roster-initialized',
        'attendance:session:4:criteria',
      ],
      ['4'],
    );
  });
});

describe('RedisAttendanceRecordBuffer roster insert', () => {
  const absent = (sessionId: number, userId: number) => ({
    sessionId,
    userId,
    status: 'absent' as const,
    checkedInAt: null,
    latitude: null,
    longitude: null,
    accuracy: null,
    updateBy: null,
  });

  it('ghi roster theo lô 500 record mỗi lần gọi Lua, dùng HSETNX', async () => {
    const redisService = {
      eval: jest.fn().mockResolvedValue(0),
    } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    await buffer.insertRecordsIfAbsent(
      Array.from({ length: 1001 }, (_, i) => absent(7, i + 1)),
    );

    const calls = (redisService.eval as jest.Mock).mock.calls as [
      string,
      string[],
      string[],
    ][];
    expect(calls.map(([, , args]) => args.length)).toEqual([1001, 1001, 3]);
    for (const [script, keys, args] of calls) {
      expect(script).toContain('HSETNX');
      expect(keys).toEqual([
        'attendance:buffer:7',
        'attendance:open-buffers',
        'attendance:session:7:criteria',
      ]);
      expect(args[0]).toBe('7');
    }
    const [, , firstArgs] = calls[0];
    expect(firstArgs[1]).toBe('1');
    expect(JSON.parse(firstArgs[2])).toMatchObject({
      userId: 1,
      status: 'absent',
    });
    const [, , lastArgs] = calls[2];
    expect(lastArgs[1]).toBe('1001');
  });

  it('dừng các lô tiếp theo nếu phiên bị hủy sau lô đầu', async () => {
    const redis = {
      eval: jest.fn().mockResolvedValueOnce(0).mockResolvedValue(1),
    };
    const buffer = new RedisAttendanceRecordBuffer(
      redis as unknown as RedisService,
    );
    await buffer.insertRecordsIfAbsent(
      Array.from({ length: 1001 }, (_, i) => absent(7, i + 1)),
    );
    expect(redis.eval).toHaveBeenCalledTimes(2);
  });

  it('không gọi Redis khi roster rỗng', async () => {
    const redisService = { eval: jest.fn() } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    await buffer.insertRecordsIfAbsent([]);

    expect(redisService.eval).not.toHaveBeenCalled();
  });
});

describe('RedisAttendanceRecordBuffer open-buffers index', () => {
  const stored = (sessionId: number, userId: number) =>
    JSON.stringify({
      sessionId,
      userId,
      status: 'absent',
      checkedInAt: null,
      latitude: null,
      longitude: null,
      accuracy: null,
      updateBy: null,
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

  it('findByUser chỉ đọc buffer trong tập chỉ mục, không SCAN', async () => {
    const redisService = {
      smembers: jest.fn().mockResolvedValue(['3', '8']),
      eval: jest.fn().mockResolvedValue(['', stored(8, 5)]),
      scan: jest.fn(),
    } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    const records = await buffer.findByUser(5);

    expect(redisService.scan).not.toHaveBeenCalled();
    expect(redisService.smembers).toHaveBeenCalledWith(
      'attendance:open-buffers',
    );
    expect(redisService.eval).toHaveBeenCalledWith(
      expect.stringContaining('HGET'),
      ['attendance:buffer:3', 'attendance:buffer:8'],
      ['5'],
    );
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ sessionId: 8, userId: 5 });
  });

  it('findByUser không gọi Lua khi không có buffer nào mở', async () => {
    const redisService = {
      smembers: jest.fn().mockResolvedValue([]),
      eval: jest.fn(),
    } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    await expect(buffer.findByUser(5)).resolves.toEqual([]);
    expect(redisService.eval).not.toHaveBeenCalled();
  });

  it('ghi roster và xoá buffer cùng cập nhật tập chỉ mục', async () => {
    const redisService = {
      eval: jest.fn().mockResolvedValue(0),
    } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    await buffer.insertRecordsIfAbsent([
      {
        sessionId: 7,
        userId: 1,
        status: 'absent',
        checkedInAt: null,
        latitude: null,
        longitude: null,
        accuracy: null,
        updateBy: null,
      },
    ]);
    await buffer.completeSessionFlush(7);

    const calls = (redisService.eval as jest.Mock).mock.calls as [
      string,
      string[],
      string[],
    ][];
    expect(calls[0][0]).toContain('SADD');
    expect(calls[0][1]).toEqual([
      'attendance:buffer:7',
      'attendance:open-buffers',
      'attendance:session:7:criteria',
    ]);
    expect(calls[0][2][0]).toBe('7');
    expect(calls[1][0]).toContain('SREM');
    expect(calls[1][1]).toContain('attendance:open-buffers');
    expect(calls[1][2]).toEqual(['7']);
  });

  it('lúc khởi động nạp các buffer có sẵn vào tập chỉ mục', async () => {
    const redisService = {
      scan: jest
        .fn()
        .mockResolvedValueOnce(['17', ['attendance:buffer:3']])
        .mockResolvedValueOnce(['0', ['attendance:buffer:12']]),
      sadd: jest.fn(),
    } as unknown as RedisService;
    const buffer = new RedisAttendanceRecordBuffer(redisService);

    await buffer.onModuleInit();

    expect(redisService.sadd).toHaveBeenCalledWith(
      'attendance:open-buffers',
      '3',
      '12',
    );
  });
});
