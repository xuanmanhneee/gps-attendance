import { Test, TestingModule } from '@nestjs/testing';
import { HealthService } from './health.service';
import { PrismaService } from '../common/database/prisma.service';
import { RedisService } from '../redis/redis.service';

describe('HealthService', () => {
  let service: HealthService;
  let prisma: { $queryRawUnsafe: jest.Mock };
  let redis: { zcard: jest.Mock };
  let memoryUsage: jest.SpyInstance;

  beforeEach(async () => {
    prisma = {
      $queryRawUnsafe: jest.fn(),
    };
    redis = { zcard: jest.fn().mockResolvedValue(0) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HealthService,
        { provide: PrismaService, useValue: prisma },
        { provide: RedisService, useValue: redis },
      ],
    }).compile();

    service = module.get<HealthService>(HealthService);
    memoryUsage = jest.spyOn(process, 'memoryUsage').mockReturnValue({
      rss: 1024 * 1024,
      heapTotal: 1024 * 1024,
      heapUsed: 512 * 1024,
      external: 0,
      arrayBuffers: 0,
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    memoryUsage.mockRestore();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should report ok status when database is connected', async () => {
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce([{ '?column?': 1 }]) // SELECT 1
      .mockResolvedValueOnce([{ count: '5' }]); // migration count

    const result = await service.check();

    expect(result.status).toBe('ok');
    expect(result.database.status).toBe('connected');
    expect(result.migrations.status).toBe('applied');
    expect(result.migrations.appliedCount).toBe(5);
    expect(result.system.memory.rssMb).toBeGreaterThan(0);
    expect(result.system.cpu.cores).toBeGreaterThan(0);
  });

  it('should report error status when database fails', async () => {
    prisma.$queryRawUnsafe.mockRejectedValueOnce(
      new Error('Connection timeout'),
    );

    const result = await service.check();

    expect(result.status).toBe('error');
    expect(result.database.status).toBe('error');
    expect(result.database.error).toContain('Connection timeout');
  });

  it('reports overload when the attempt queue exceeds 2,000 entries', async () => {
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce([{ '?column?': 1 }])
      .mockResolvedValueOnce([{ count: '5' }]);
    redis.zcard.mockResolvedValueOnce(2_001);

    const result = await service.check();

    expect(result.status).toBe('overloaded');
    expect(result.attemptQueue).toMatchObject({
      status: 'overloaded',
      backlog: 2_001,
      backpressureThreshold: 2_000,
    });

    expect(result.warnings).toEqual([
      expect.objectContaining({
        code: 'ATTENDANCE_ATTEMPT_QUEUE_BACKLOG_HIGH',
      }),
    ]);
  });

  it('reports an error when the Redis queue cannot be checked', async () => {
    prisma.$queryRawUnsafe
      .mockResolvedValueOnce([{ '?column?': 1 }])
      .mockResolvedValueOnce([{ count: '5' }]);
    redis.zcard.mockRejectedValueOnce(new Error('Redis unavailable'));

    const result = await service.check();

    expect(result.status).toBe('error');
    expect(result.attemptQueue).toMatchObject({
      status: 'error',
      backlog: null,
      error: 'Redis unavailable',
    });
  });

  it('allows the exact backpressure threshold and caches queue reads for 500ms', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-04T00:00:00Z'));
    redis.zcard.mockResolvedValue(2_000);

    await expect(
      service.getAttemptQueueBackpressureState(),
    ).resolves.toMatchObject({
      backlog: 2_000,
      threshold: 2_000,
      overloaded: false,
    });
    await service.getAttemptQueueBackpressureState();
    expect(redis.zcard).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(500);
    await service.getAttemptQueueBackpressureState();
    expect(redis.zcard).toHaveBeenCalledTimes(2);
  });
});
