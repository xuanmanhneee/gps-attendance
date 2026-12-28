import { RedisAttendanceCheckInStore } from './redis-attendance-check-in.store';

const createRecordsService = () => ({
  syncCommittedCheckIn: jest.fn().mockResolvedValue(undefined),
});

describe('RedisAttendanceCheckInStore', () => {
  it('replays the same idempotency result and rejects a different payload hash', async () => {
    const prisma = {
      attendanceAttempt: {
        findFirst: jest.fn().mockResolvedValue({
          requestHash: 'hash-1',
          result: 'REVIEW',
          reasons: ['DEVICE_UNVERIFIED'],
        }),
      },
    };
    const store = new RedisAttendanceCheckInStore(
      {} as never,
      prisma as never,
      createRecordsService() as never,
    );

    await expect(
      store.findIdempotencyResult(8, 24, 'key-1', 'hash-1'),
    ).resolves.toEqual({
      status: 'REVIEW',
      reasons: ['DEVICE_UNVERIFIED'],
    });
    await expect(
      store.findIdempotencyResult(8, 24, 'key-1', 'different-hash'),
    ).rejects.toMatchObject({
      response: {
        code: 'ATTENDANCE_CHECK_IN_IDEMPOTENCY_KEY_REUSED',
      },
    });
  });

  it('uses the warmed roster marker instead of querying PostgreSQL for an uncached device', async () => {
    const redis = {
      get: jest.fn().mockResolvedValue(null),
      exists: jest.fn().mockResolvedValue(1),
      set: jest.fn(),
    };
    const loadFromDatabase = jest.fn();
    const store = new RedisAttendanceCheckInStore(
      redis as never,
      {} as never,
      createRecordsService() as never,
    );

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
    const transaction = {
      attendanceAttempt: {
        findUnique: jest.fn().mockResolvedValue({ id: 1 }),
        update: jest.fn().mockResolvedValue({ id: 1 }),
      },
      attendanceRecord: { updateMany: jest.fn() },
      attendanceCheckInOutbox: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      attendanceAttempt: {
        create: jest.fn().mockResolvedValue({ id: 1 }),
      },
      $transaction: jest.fn((callback) => callback(transaction)),
    };
    const store = new RedisAttendanceCheckInStore(
      redis as never,
      prisma as never,
      createRecordsService() as never,
    );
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

  it('commits the attendance record and outbox event in one PostgreSQL transaction', async () => {
    const redis = { eval: jest.fn().mockResolvedValue(1) };
    const record = {
      sessionId: 8,
      userId: 24,
      status: 'present' as const,
      deviceId: 'device-24',
      checkedInAt: new Date('2026-12-27T10:00:00.000Z'),
      latitude: 11.95,
      longitude: 108.44,
      accuracy: 10,
      distanceMeters: 20,
      updatedBy: 24,
      reasons: [],
    };
    const transaction = {
      attendanceAttempt: {
        findUnique: jest.fn().mockResolvedValue({ id: 91 }),
        update: jest.fn().mockResolvedValue({ id: 91 }),
      },
      attendanceRecord: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      attendanceCheckInOutbox: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(transaction)),
    };
    const recordsService = createRecordsService();
    const store = new RedisAttendanceCheckInStore(
      redis as never,
      prisma as never,
      recordsService as never,
    );

    await store.completeAttempt('queue-id', 'APPROVED', [], record);

    expect(transaction.attendanceRecord.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          sessionId: 8,
          userId: 24,
          status: 'absent',
          updatedBy: null,
        },
        data: expect.objectContaining({
          status: 'present',
          deviceId: 'device-24',
        }),
      }),
    );
    expect(transaction.attendanceCheckInOutbox.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({
            attemptQueueId: 'queue-id',
            payload: {
              record: expect.objectContaining({
                sessionId: 8,
                userId: 24,
                status: 'present',
              }),
            },
          }),
        ],
        skipDuplicates: true,
      }),
    );
    expect(recordsService.syncCommittedCheckIn).toHaveBeenCalledWith(record);
  });

  it('backs off transient outbox failures and moves exhausted events to the DLQ', async () => {
    const events = [
      {
        id: 1,
        attemptQueueId: 'retry-queue-id',
        payload: { record: null },
        status: 'pending',
        attempts: 0,
      },
      {
        id: 2,
        attemptQueueId: 'dead-letter-queue-id',
        payload: { record: null },
        status: 'pending',
        attempts: 7,
      },
    ];
    const outboxUpdates: Array<{ where: unknown; data: unknown }> = [];
    const prisma = {
      attendanceAttempt: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      attendanceCheckInOutbox: {
        findMany: jest.fn().mockResolvedValue(events),
        updateMany: jest.fn(async (input) => {
          outboxUpdates.push(input);
          return {
            count: Array.isArray(input.where?.id?.in)
              ? input.where.id.in.length
              : 1,
          };
        }),
      },
    };
    const redis = {
      eval: jest.fn().mockResolvedValue(1),
      set: jest.fn().mockResolvedValue('OK'),
      zrangebyscore: jest.fn().mockResolvedValue([]),
    };
    const store = new RedisAttendanceCheckInStore(
      redis as never,
      prisma as never,
      createRecordsService() as never,
    );

    await store.flushQueuedAttempts();

    expect(outboxUpdates).toHaveLength(3);
    expect(outboxUpdates[1].data).toEqual(
      expect.objectContaining({
        attempts: 1,
        status: 'pending',
        lastError: expect.stringContaining('no completed attendance attempt'),
      }),
    );
    expect(outboxUpdates[2].data).toEqual(
      expect.objectContaining({
        attempts: 8,
        status: 'failed',
      }),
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
        findMany: jest.fn().mockImplementation((args) =>
          args.where?.queueId
            ? [{ id: 91, queueId: attemptId, sessionId: 8, userId: 24 }]
            : [],
        ),
      },
      attendanceCheckInOutbox: {
        findMany: jest.fn().mockResolvedValue([]),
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
      createRecordsService() as never,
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
        findMany: jest.fn().mockResolvedValue([]),
      },
      attendanceCheckInOutbox: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const store = new RedisAttendanceCheckInStore(
      redis as never,
      prisma as never,
      createRecordsService() as never,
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
            async ({
              where,
            }: {
              where: { result?: null; queueId?: { in: string[] } };
            }) =>
              where.result === null
                ? []
                : (where.queueId?.in ?? []).map((queueId, index) => {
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
        attendanceCheckInOutbox: {
          findMany: jest.fn().mockResolvedValue([]),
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
        createRecordsService() as never,
      );
      const secondWorker = new RedisAttendanceCheckInStore(
        redis as never,
        prisma as never,
        createRecordsService() as never,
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

  it('aborts before touching Redis when the outbox write fails inside the transaction', async () => {
    const redis = { eval: jest.fn() };
    const transaction = {
      attendanceAttempt: {
        findUnique: jest.fn().mockResolvedValue({ id: 91 }),
        update: jest.fn().mockResolvedValue({ id: 91 }),
      },
      attendanceRecord: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      attendanceCheckInOutbox: {
        createMany: jest.fn().mockRejectedValue(new Error('outbox disk full')),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(transaction)),
    };
    const recordsService = createRecordsService();
    const store = new RedisAttendanceCheckInStore(
      redis as never,
      prisma as never,
      recordsService as never,
    );

    await expect(
      store.completeAttempt('queue-rollback', 'APPROVED', [], {
        sessionId: 8,
        userId: 24,
        status: 'present',
        deviceId: 'device-24',
        checkedInAt: new Date('2026-12-27T10:00:00.000Z'),
        latitude: 11.95,
        longitude: 108.44,
        accuracy: 10,
        distanceMeters: 20,
        updatedBy: 24,
        reasons: [],
      }),
    ).rejects.toThrow('outbox disk full');

    expect(recordsService.syncCommittedCheckIn).not.toHaveBeenCalled();
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('still succeeds when Redis fails after the PostgreSQL transaction commits', async () => {
    const redis = {
      eval: jest.fn().mockRejectedValue(new Error('Redis unavailable')),
    };
    const transaction = {
      attendanceAttempt: {
        findUnique: jest.fn().mockResolvedValue({ id: 92 }),
        update: jest.fn().mockResolvedValue({ id: 92 }),
      },
      attendanceRecord: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      attendanceCheckInOutbox: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(transaction)),
    };
    const recordsService = {
      syncCommittedCheckIn: jest
        .fn()
        .mockRejectedValue(new Error('Buffer write failed')),
    };
    const store = new RedisAttendanceCheckInStore(
      redis as never,
      prisma as never,
      recordsService as never,
    );

    await expect(
      store.completeAttempt('queue-after-commit', 'APPROVED', [], {
        sessionId: 8,
        userId: 24,
        status: 'present',
        deviceId: 'device-24',
        checkedInAt: new Date('2026-12-27T10:00:00.000Z'),
        latitude: 11.95,
        longitude: 108.44,
        accuracy: 10,
        distanceMeters: 20,
        updatedBy: 24,
        reasons: [],
      }),
    ).resolves.toBeUndefined();

    expect(transaction.attendanceCheckInOutbox.createMany).toHaveBeenCalledTimes(1);
  });

  it('maps a unique present-device database violation to DUPLICATE_DEVICE', async () => {
    const transaction = {
      attendanceAttempt: {
        findUnique: jest.fn().mockResolvedValue({ id: 93 }),
      },
      attendanceRecord: {
        updateMany: jest.fn().mockRejectedValue({ code: 'P2002' }),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(transaction)),
    };
    const redis = { eval: jest.fn() };
    const store = new RedisAttendanceCheckInStore(
      redis as never,
      prisma as never,
      createRecordsService() as never,
    );

    await expect(
      store.completeAttempt('queue-dup-device', 'APPROVED', [], {
        sessionId: 8,
        userId: 25,
        status: 'present',
        deviceId: 'shared-device',
        checkedInAt: new Date('2026-12-27T10:00:00.000Z'),
        latitude: 11.95,
        longitude: 108.44,
        accuracy: 10,
        distanceMeters: 20,
        updatedBy: 25,
        reasons: [],
      }),
    ).rejects.toMatchObject({
      response: { code: 'ATTENDANCE_CHECK_IN_DUPLICATE_DEVICE' },
    });

    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('replays a completed attempt on concurrent createAttempt P2002 without touching Redis', async () => {
    const redis = { eval: jest.fn() };
    const prisma = {
      attendanceAttempt: {
        create: jest.fn().mockRejectedValue({ code: 'P2002' }),
        findFirst: jest.fn().mockResolvedValue({
          queueId: 'existing-queue-id',
          requestHash: 'hash-same',
          result: 'APPROVED',
          reasons: [],
        }),
      },
    };
    const store = new RedisAttendanceCheckInStore(
      redis as never,
      prisma as never,
      createRecordsService() as never,
    );

    const attempt = await store.createAttempt({
      sessionId: 8,
      userId: 24,
      latitude: 11.95,
      longitude: 108.44,
      accuracy: 10,
      distanceToCenter: 20,
      deviceId: 'device-24',
      isMockLocation: false,
      idempotencyKey: 'idem-concurrent',
      requestHash: 'hash-same',
    });

    expect(attempt).toEqual({
      id: 'existing-queue-id',
      count: 0,
      replayResult: { status: 'VALID' },
    });
    expect(redis.eval).not.toHaveBeenCalled();
  });

  it('throws IDEMPOTENCY_IN_PROGRESS when an in-flight key does not finish in time', async () => {
    jest.useFakeTimers();
    try {
      const prisma = {
        attendanceAttempt: {
          findFirst: jest.fn().mockResolvedValue({
            requestHash: 'hash-in-flight',
            result: null,
            reasons: [],
          }),
        },
      };
      const store = new RedisAttendanceCheckInStore(
        {} as never,
        prisma as never,
        createRecordsService() as never,
      );

      const promise = store.findIdempotencyResult(
        8,
        24,
        'idem-slow',
        'hash-in-flight',
      );
      const assertion = expect(promise).rejects.toMatchObject({
        response: { code: 'ATTENDANCE_CHECK_IN_IDEMPOTENCY_IN_PROGRESS' },
      });
      await jest.advanceTimersByTimeAsync(5_100);
      await assertion;
    } finally {
      jest.useRealTimers();
    }
  });

  it('recovers abandoned incomplete attempts into REJECTED with an outbox event', async () => {
    const transaction = {
      attendanceAttempt: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      attendanceCheckInOutbox: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      attendanceAttempt: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ id: 77, queueId: 'abandoned-queue-id' }])
          .mockResolvedValue([]),
      },
      attendanceCheckInOutbox: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      $transaction: jest.fn((callback) => callback(transaction)),
    };
    const redis = {
      eval: jest.fn().mockResolvedValue(1),
      set: jest.fn().mockResolvedValue('OK'),
      zrangebyscore: jest.fn().mockResolvedValue([]),
    };
    const store = new RedisAttendanceCheckInStore(
      redis as never,
      prisma as never,
      createRecordsService() as never,
    );

    await store.flushQueuedAttempts();

    expect(transaction.attendanceAttempt.updateMany).toHaveBeenCalledWith({
      where: { id: 77, result: null },
      data: { result: 'REJECTED', reasons: ['ATTEMPT_INCOMPLETE'] },
    });
    expect(transaction.attendanceCheckInOutbox.createMany).toHaveBeenCalledWith({
      data: [{ attemptQueueId: 'abandoned-queue-id', payload: { record: null } }],
      skipDuplicates: true,
    });
  });

  it('marks a valid outbox event as processed after idempotent replay', async () => {
    const attemptId = '0e3fa65f-946e-439b-9ab0-4dc15e4124d0';
    const outboxUpdates: Array<{ where: unknown; data: unknown }> = [];
    const record = {
      sessionId: 8,
      userId: 24,
      status: 'present' as const,
      deviceId: 'device-24',
      checkedInAt: '2026-12-27T10:00:00.000Z',
      latitude: 11.95,
      longitude: 108.44,
      accuracy: 10,
      distanceMeters: 20,
      updatedBy: 24,
      reasons: [],
      updatedAt: '2026-12-27T10:00:00.000Z',
    };
    const prisma = {
      attendanceAttempt: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValue([
            { id: 88, queueId: attemptId, sessionId: 8, userId: 24 },
          ]),
        findUnique: jest.fn().mockResolvedValue({
          id: 88,
          queueId: attemptId,
          sessionId: 8,
          userId: 24,
          latitude: 11.95,
          longitude: 108.44,
          accuracy: 10,
          distanceToCenter: 20,
          deviceId: 'device-24',
          isMockLocation: false,
          createdAt: new Date('2026-12-27T10:00:00.000Z'),
          result: 'APPROVED',
          reasons: [],
          metadata: null,
          attestation: null,
        }),
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      registeredDevice: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 44, userId: 24, deviceId: 'device-24' }]),
      },
      attendanceHistoryEvent: {
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      deviceIntegrityCheck: {
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      auditLog: {
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      attendanceCheckInOutbox: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 10,
            attemptQueueId: attemptId,
            payload: { record },
            status: 'pending',
            attempts: 0,
          },
        ]),
        updateMany: jest.fn(async (input) => {
          outboxUpdates.push(input);
          return {
            count: Array.isArray(input.where?.id?.in)
              ? input.where.id.in.length
              : 1,
          };
        }),
      },
    };
    const redis = {
      eval: jest.fn().mockResolvedValue(1),
      set: jest.fn().mockResolvedValue('OK'),
      zrangebyscore: jest.fn().mockResolvedValue([]),
    };
    const recordsService = createRecordsService();
    const store = new RedisAttendanceCheckInStore(
      redis as never,
      prisma as never,
      recordsService as never,
    );

    await store.flushQueuedAttempts();

    expect(prisma.attendanceAttempt.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ skipDuplicates: true }),
    );
    expect(recordsService.syncCommittedCheckIn).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 8, userId: 24, status: 'present' }),
    );
    expect(outboxUpdates[1]).toEqual({
      where: { id: 10, status: 'processing' },
      data: expect.objectContaining({
        status: 'processed',
        lastError: null,
        processedAt: expect.any(Date),
      }),
    });
  });

  it('claims and processes multiple due outbox events in one batch', async () => {
    const idA = '11111111-1111-4111-8111-111111111111';
    const idB = '22222222-2222-4222-8222-222222222222';
    const events = [
      { id: 101, attemptQueueId: idA, payload: { record: null }, status: 'pending', attempts: 0 },
      { id: 102, attemptQueueId: idB, payload: { record: null }, status: 'pending', attempts: 0 },
    ];
    const attemptRows = [
      {
        id: 1,
        queueId: idA,
        sessionId: 8,
        userId: 24,
        latitude: 11.95,
        longitude: 108.44,
        accuracy: 10,
        distanceToCenter: 20,
        deviceId: 'device-24',
        isMockLocation: false,
        createdAt: new Date('2026-12-27T10:00:00.000Z'),
        result: 'APPROVED',
        reasons: [],
        metadata: null,
        attestation: null,
      },
      {
        id: 2,
        queueId: idB,
        sessionId: 8,
        userId: 25,
        latitude: 11.95,
        longitude: 108.44,
        accuracy: 10,
        distanceToCenter: 20,
        deviceId: 'device-25',
        isMockLocation: false,
        createdAt: new Date('2026-12-27T10:00:00.000Z'),
        result: 'APPROVED',
        reasons: [],
        metadata: null,
        attestation: null,
      },
    ];
    const outboxUpdateCalls: Array<{ where: unknown; data: unknown }> = [];
    const prisma = {
      attendanceAttempt: {
        findMany: jest.fn(async ({ where }: { where: { result?: null; queueId?: { in: string[] } } }) =>
          where.result === null ? [] : attemptRows,
        ),
        findUnique: jest.fn(),
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      registeredDevice: {
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
        findMany: jest.fn().mockResolvedValue([
          { id: 11, userId: 24, deviceId: 'device-24' },
          { id: 12, userId: 25, deviceId: 'device-25' },
        ]),
      },
      attendanceHistoryEvent: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
      deviceIntegrityCheck: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
      auditLog: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
      attendanceCheckInOutbox: {
        findMany: jest.fn().mockResolvedValue(events),
        updateMany: jest.fn(async (input) => {
          outboxUpdateCalls.push(input);
          return { count: 2 };
        }),
      },
    };
    const redis = {
      eval: jest.fn().mockResolvedValue(1),
      set: jest.fn().mockResolvedValue('OK'),
      zrangebyscore: jest.fn().mockResolvedValue([]),
    };
    const store = new RedisAttendanceCheckInStore(
      redis as never,
      prisma as never,
      createRecordsService() as never,
    );

    await store.flushQueuedAttempts();

    expect(prisma.attendanceAttempt.findUnique).not.toHaveBeenCalled();
    expect(prisma.attendanceAttempt.createMany).not.toHaveBeenCalled();
    expect(outboxUpdateCalls).toHaveLength(2);
    expect(outboxUpdateCalls[1]).toEqual({
      where: { id: { in: [101, 102] }, status: 'processing' },
      data: expect.objectContaining({ status: 'processed', lastError: null }),
    });
  });

  it('persists attestation result inside the completeAttempt update without an extra DB write', async () => {
    const attestation = {
      provider: 'PLAY_INTEGRITY',
      verdict: 'PLAY_INTEGRITY_VERIFIED',
      reasons: [],
    };
    const transaction = {
      attendanceAttempt: {
        update: jest.fn().mockResolvedValue({ id: 55 }),
      },
      attendanceRecord: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      attendanceCheckInOutbox: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      attendanceAttempt: {
        update: jest.fn(),
      },
      $transaction: jest.fn((callback) => callback(transaction)),
    };
    const redis = { eval: jest.fn().mockResolvedValue(1) };
    const store = new RedisAttendanceCheckInStore(
      redis as never,
      prisma as never,
      createRecordsService() as never,
    );

    await store.setAttestationResult('queue-attest-fold', attestation);
    expect(prisma.attendanceAttempt.update).not.toHaveBeenCalled();

    await store.completeAttempt('queue-attest-fold', 'APPROVED', []);
    expect(transaction.attendanceAttempt.update).toHaveBeenCalledWith({
      where: { queueId: 'queue-attest-fold' },
      data: {
        result: 'APPROVED',
        reasons: [],
        attestation,
      },
    });
  });

  it('only increments the rate-limit counter in Redis when CDC_OUTBOX_ENABLED=true', async () => {
    const previous = process.env.CDC_OUTBOX_ENABLED;
    process.env.CDC_OUTBOX_ENABLED = 'true';
    try {
      const prisma = {
        attendanceAttempt: {
          create: jest.fn().mockResolvedValue({ id: 77 }),
        },
      };
      const redis = { eval: jest.fn().mockResolvedValue(1) };
      const store = new RedisAttendanceCheckInStore(
        redis as never,
        prisma as never,
        createRecordsService() as never,
      );

      const created = await store.createAttempt({
        sessionId: 809,
        userId: 10,
        latitude: 11.95,
        longitude: 108.44,
        accuracy: 10,
        distanceToCenter: 0,
        deviceId: 'device-10',
        isMockLocation: false,
        platform: 'android',
        model: 'Pixel',
      });

      expect(created.count).toBe(1);
      expect(redis.eval).toHaveBeenCalledTimes(1);
      expect(redis.eval).toHaveBeenCalledWith(
        expect.not.stringContaining('HSET'),
        ['attendance:attempts:count:809:10'],
        [expect.any(String)],
      );
    } finally {
      if (previous === undefined) delete process.env.CDC_OUTBOX_ENABLED;
      else process.env.CDC_OUTBOX_ENABLED = previous;
    }
  });
});
