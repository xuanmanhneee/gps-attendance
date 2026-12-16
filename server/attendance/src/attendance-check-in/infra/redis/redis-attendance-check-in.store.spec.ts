import { RedisAttendanceCheckInStore } from './redis-attendance-check-in.store';

describe('RedisAttendanceCheckInStore', () => {
  it('uses the warmed roster marker instead of querying PostgreSQL for an uncached device', async () => {
    const redis = {
      get: jest.fn().mockResolvedValue(null),
      exists: jest.fn().mockResolvedValue(1),
      set: jest.fn(),
    };
    const loadFromDatabase = jest.fn();
    const store = new RedisAttendanceCheckInStore(redis as never, {} as never);

    await expect(
      store.getDeviceTrustStatus(24, 'new-device', loadFromDatabase),
    ).resolves.toBe('UNVERIFIED');

    expect(redis.get).toHaveBeenCalledWith(
      'attendance:device-trust:24:new-device',
    );
    expect(redis.exists).toHaveBeenCalledWith(
      'attendance:device-trust:24:warmed',
    );
    expect(loadFromDatabase).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('creates a Redis-backed attempt and finalizes it for asynchronous persistence', async () => {
    const redis = {
      eval: jest.fn().mockResolvedValueOnce(2).mockResolvedValueOnce(1),
    };
    const store = new RedisAttendanceCheckInStore(redis as never, {} as never);
    const input = {
      sessionId: 8,
      userId: 24,
      latitude: 11.95,
      longitude: 108.44,
      accuracy: 10,
      distanceToCenter: 20,
      deviceId: 'device-24',
      isMockLocation: false,
      platform: 'android',
      model: 'Pixel',
    };

    const attempt = await store.createAttempt(input);
    await store.completeAttempt(attempt.id, 'REVIEW', ['DEVICE_UNVERIFIED']);

    expect(attempt.count).toBe(2);
    expect(redis.eval).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("redis.call('INCR'"),
      [
        'attendance:attempts:count:8:24',
        'attendance:attempts:pending',
        'attendance:attempts:pending-index',
      ],
      [
        '120000',
        attempt.id,
        JSON.stringify({ input }),
        expect.any(String),
        expect.any(String),
      ],
    );
    expect(redis.eval).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("redis.call('ZADD', KEYS[3]"),
      [
        'attendance:attempts:pending',
        'attendance:attempts:pending-index',
        'attendance:attempts:queue',
        'attendance:attempts:queue:shard:0',
      ],
      [
        attempt.id,
        'REVIEW',
        JSON.stringify(['DEVICE_UNVERIFIED']),
        expect.any(String),
        '1',
      ],
    );
  });

  it('batch-persists completed attempts before acknowledging them in Redis', async () => {
    const attemptId = 'c8c0b9cf-34d6-4b6c-8738-c34543901739';
    const queuedAttempt = {
      id: attemptId,
      input: {
        sessionId: 8,
        userId: 24,
        latitude: 11.95,
        longitude: 108.44,
        accuracy: 10,
        distanceToCenter: 20,
        deviceId: 'device-24',
        isMockLocation: false,
        platform: 'android',
        model: 'Pixel',
        metadata: {
          ble: {
            status: 'PASS',
            rssi: -68,
            expectedFloor: 3,
            detectedFloor: 3,
          },
        },
      },
      createdAt: '2026-11-08T19:00:00.000Z',
      result: 'APPROVED',
      reasonsJson: '[]',
      attestationJson: JSON.stringify({
        provider: 'PLAY_INTEGRITY',
        verdict: 'PLAY_INTEGRITY_VERIFIED',
        reasons: [],
      }),
    };
    const redis = {
      set: jest.fn().mockResolvedValue('OK'),
      eval: jest.fn().mockResolvedValue(1),
      zrangebyscore: jest.fn().mockResolvedValue([attemptId]),
      hget: jest.fn().mockResolvedValue(JSON.stringify(queuedAttempt)),
    };
    const prisma = {
      attendanceSession: {
        findMany: jest.fn().mockResolvedValue([{ id: 8 }]),
      },
      registeredDevice: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 44, userId: 24, deviceId: 'device-24' }]),
      },
      attendanceAttempt: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: 91, queueId: attemptId, sessionId: 8, userId: 24 },
          ]),
      },
      attendanceHistoryEvent: {
        createMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      deviceIntegrityCheck: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      auditLog: {
        createMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
    };
    const store = new RedisAttendanceCheckInStore(
      redis as never,
      prisma as never,
    );

    await store.flushQueuedAttempts();

    expect(prisma.attendanceAttempt.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({
            queueId: attemptId,
            sessionId: 8,
            userId: 24,
            result: 'APPROVED',
            reasons: [],
            metadata: {
              ble: {
                status: 'PASS',
                rssi: -68,
                expectedFloor: 3,
                detectedFloor: 3,
              },
            },
          }),
        ],
        skipDuplicates: true,
      }),
    );
    expect(prisma.registeredDevice.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isActive: true,
          OR: [{ userId: 24, deviceId: 'device-24' }],
        },
        data: expect.objectContaining({
          platform: 'android',
          model: 'Pixel',
        }),
      }),
    );
    expect(prisma.registeredDevice.createMany).not.toHaveBeenCalled();
    expect(prisma.attendanceHistoryEvent.createMany).toHaveBeenCalled();
    expect(prisma.deviceIntegrityCheck.createMany).toHaveBeenCalled();
    expect(prisma.auditLog.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({
            action: 'CHECK_IN_RESULT',
            metadata: expect.objectContaining({
              metadata: queuedAttempt.input.metadata,
            }),
          }),
        ]),
      }),
    );

    const redisScripts = redis.eval.mock.calls.map(([script]) => script);
    const acknowledgeIndex = redisScripts.findIndex((script) =>
      script.includes("redis.call('HDEL'"),
    );
    const releaseIndex = redisScripts.findIndex((script) =>
      script.includes("redis.call('GET', KEYS[1])"),
    );
    expect(acknowledgeIndex).toBeGreaterThan(0);
    expect(releaseIndex).toBeGreaterThan(acknowledgeIndex);
  });

  it('parks attempts for deleted sessions so they do not block later batches', async () => {
    const attemptId = 'c8c0b9cf-34d6-4b6c-8738-c34543901739';
    const queuedAttempt = {
      id: attemptId,
      input: {
        sessionId: 99,
        userId: 24,
        latitude: 11.95,
        longitude: 108.44,
        accuracy: 10,
        distanceToCenter: 20,
        deviceId: 'device-24',
        isMockLocation: false,
        platform: 'android',
        model: 'Pixel',
      },
      createdAt: '2026-11-08T19:00:00.000Z',
      result: 'REJECTED',
      reasonsJson: '[]',
    };
    const redis = {
      set: jest.fn().mockResolvedValue('OK'),
      eval: jest.fn().mockResolvedValue(1),
      zrangebyscore: jest.fn().mockResolvedValue([attemptId]),
      hget: jest.fn().mockResolvedValue(JSON.stringify(queuedAttempt)),
    };
    const prisma = {
      attendanceSession: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      attendanceAttempt: {
        createMany: jest.fn(),
      },
    };
    const store = new RedisAttendanceCheckInStore(
      redis as never,
      prisma as never,
    );

    await store.flushQueuedAttempts();

    expect(prisma.attendanceSession.findMany).toHaveBeenCalledWith({
      where: { id: { in: [99] } },
      select: { id: true },
    });
    expect(redis.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('HSET', KEYS[3]"),
      [
        'attendance:attempts:pending',
        'attendance:attempts:queue',
        'attendance:attempts:dead-letter',
        'attendance:attempts:queue:shard:0',
      ],
      [attemptId, '99', expect.any(String), '1'],
    );
    expect(prisma.attendanceAttempt.createMany).not.toHaveBeenCalled();
  });

  it('drains partitioned shards under separate locks without persisting duplicate queue IDs', async () => {
    const previousWorkerShards = process.env.WORKER_SHARDS;
    process.env.WORKER_SHARDS = '2';

    try {
      const attempts = [
        {
          id: 'attempt-session-8',
          input: {
            sessionId: 8,
            userId: 24,
            latitude: 11.95,
            longitude: 108.44,
            accuracy: 10,
            distanceToCenter: 20,
            deviceId: 'device-24',
            isMockLocation: false,
            platform: 'android',
            model: 'Pixel',
          },
          createdAt: '2026-11-08T19:00:00.000Z',
          result: 'APPROVED',
          reasonsJson: '[]',
        },
        {
          id: 'attempt-session-9',
          input: {
            sessionId: 9,
            userId: 25,
            latitude: 11.95,
            longitude: 108.44,
            accuracy: 10,
            distanceToCenter: 20,
            deviceId: 'device-25',
            isMockLocation: false,
            platform: 'android',
            model: 'Pixel',
          },
          createdAt: '2026-11-08T19:00:00.000Z',
          result: 'APPROVED',
          reasonsJson: '[]',
        },
      ];
      const attemptsById = new Map(
        attempts.map((attempt) => [attempt.id, attempt]),
      );
      const queuedIds = new Set(attempts.map(({ id }) => id));
      const locks = new Map<string, string>();
      const redis = {
        set: jest.fn(async (key: string, value: string) => {
          if (locks.has(key)) return null;
          locks.set(key, value);
          return 'OK';
        }),
        eval: jest.fn(
          async (script: string, keys: string[], args: string[]) => {
            if (script.includes('return #ARGV - 1')) {
              args.slice(1).forEach((id) => queuedIds.delete(id));
            } else if (script.includes("if redis.call('GET', KEYS[1])")) {
              if (locks.get(keys[0]) === args[0]) locks.delete(keys[0]);
            }
            return 1;
          },
        ),
        zrangebyscore: jest.fn(async (key: string) => {
          const shard = Number(key.slice(key.lastIndexOf(':') + 1));
          return attempts
            .filter(
              ({ id, input }) =>
                input.sessionId % 2 === shard && queuedIds.has(id),
            )
            .map(({ id }) => id);
        }),
        hget: jest.fn(async (_key: string, id: string) =>
          JSON.stringify(attemptsById.get(id)),
        ),
      };
      const persistedQueueIds: string[] = [];
      const prisma = {
        attendanceSession: {
          findMany: jest.fn(
            async ({ where }: { where: { id: { in: number[] } } }) =>
              where.id.in.map((id) => ({ id })),
          ),
        },
        registeredDevice: {
          createMany: jest.fn().mockResolvedValue({ count: 2 }),
          updateMany: jest.fn().mockResolvedValue({ count: 2 }),
          findMany: jest.fn(
            async ({
              where,
            }: {
              where: { OR: Array<{ userId: number; deviceId: string }> };
            }) =>
              where.OR.map(({ userId, deviceId }, index) => ({
                id: index + 1,
                userId,
                deviceId,
              })),
          ),
        },
        attendanceAttempt: {
          createMany: jest.fn(
            async ({ data }: { data: Array<{ queueId: string }> }) => {
              persistedQueueIds.push(...data.map(({ queueId }) => queueId));
              return { count: data.length };
            },
          ),
          findMany: jest.fn(
            async ({ where }: { where: { queueId: { in: string[] } } }) =>
              where.queueId.in.map((queueId, index) => {
                const attempt = attemptsById.get(queueId)!;
                return {
                  id: index + 1,
                  queueId,
                  sessionId: attempt.input.sessionId,
                  userId: attempt.input.userId,
                };
              }),
          ),
        },
        attendanceHistoryEvent: {
          createMany: jest.fn().mockResolvedValue({ count: 2 }),
        },
        deviceIntegrityCheck: {
          createMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        auditLog: {
          createMany: jest.fn().mockResolvedValue({ count: 2 }),
        },
      };
      const firstWorker = new RedisAttendanceCheckInStore(
        redis as never,
        prisma as never,
      );
      const secondWorker = new RedisAttendanceCheckInStore(
        redis as never,
        prisma as never,
      );

      await Promise.all([
        firstWorker.flushQueuedAttempts(),
        secondWorker.flushQueuedAttempts(),
      ]);

      expect(redis.set).toHaveBeenCalledWith(
        'attendance:attempts:worker-lock:0',
        expect.any(String),
        expect.objectContaining({ ifNotExists: true }),
      );
      expect(redis.set).toHaveBeenCalledWith(
        'attendance:attempts:worker-lock:1',
        expect.any(String),
        expect.objectContaining({ ifNotExists: true }),
      );
      expect(redis.zrangebyscore).toHaveBeenCalledWith(
        'attendance:attempts:queue:shard:0',
        '-inf',
        '+inf',
        0,
        250,
      );
      expect(redis.zrangebyscore).toHaveBeenCalledWith(
        'attendance:attempts:queue:shard:1',
        '-inf',
        '+inf',
        0,
        250,
      );
      expect(persistedQueueIds.sort()).toEqual([
        'attempt-session-8',
        'attempt-session-9',
      ]);
      expect(queuedIds.size).toBe(0);
    } finally {
      if (previousWorkerShards === undefined) {
        delete process.env.WORKER_SHARDS;
      } else {
        process.env.WORKER_SHARDS = previousWorkerShards;
      }
    }
  });
});
