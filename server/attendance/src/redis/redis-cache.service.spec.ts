import type Redis from 'ioredis';
import { RedisCacheService } from './redis-cache.service';

describe('RedisCacheService', () => {
  const createMockRedis = () => {
    const pipeline = {
      get: jest.fn(),
      exists: jest.fn(),
      set: jest.fn(),
      exec: jest.fn(),
    };
    return {
      redis: {
        get: jest.fn(),
        set: jest.fn(),
        del: jest.fn(),
        ttl: jest.fn(),
        eval: jest.fn(),
        pipeline: jest.fn(() => pipeline),
        quit: jest.fn(),
        disconnect: jest.fn(),
      } as unknown as jest.Mocked<Redis>,
      pipeline,
    };
  };

  it('supports set with numeric ttl and object options including ifNotExists', async () => {
    const { redis } = createMockRedis();
    redis.set.mockResolvedValue('OK');
    const service = new RedisCacheService(redis, true);

    await service.set('k1', 'v1', 60);
    await service.set('k2', 'v2', { ttlSec: 120, ifNotExists: true });
    await service.set('k3', 'v3', { ifNotExists: true });
    await service.set('k4', 'v4');

    expect(redis.set).toHaveBeenNthCalledWith(1, 'k1', 'v1', 'EX', 60);
    expect(redis.set).toHaveBeenNthCalledWith(2, 'k2', 'v2', 'EX', 120, 'NX');
    expect(redis.set).toHaveBeenNthCalledWith(3, 'k3', 'v3', 'NX');
    expect(redis.set).toHaveBeenNthCalledWith(4, 'k4', 'v4');
    expect(service.isDedicatedCache).toBe(true);
  });

  it('batches writes with setMany and reads with pipelineRead', async () => {
    const { redis, pipeline } = createMockRedis();
    pipeline.exec
      .mockResolvedValueOnce([
        [null, 'OK'],
        [null, 'OK'],
      ])
      .mockResolvedValueOnce([
        [null, 'cached-a'],
        [null, 1],
      ]);
    const service = new RedisCacheService(redis, true);

    await service.setMany(
      [
        { key: 'a', value: '1' },
        { key: 'b', value: '2' },
      ],
      300,
    );
    const values = await service.pipelineRead([
      { type: 'get', key: 'a' },
      { type: 'exists', key: 'b' },
    ]);

    expect(pipeline.set).toHaveBeenNthCalledWith(1, 'a', '1', 'EX', 300);
    expect(pipeline.set).toHaveBeenNthCalledWith(2, 'b', '2', 'EX', 300);
    expect(pipeline.get).toHaveBeenCalledWith('a');
    expect(pipeline.exists).toHaveBeenCalledWith('b');
    expect(values).toEqual(['cached-a', 1]);
  });

  it('only quits Redis client on destroy when dedicated', async () => {
    const dedicated = createMockRedis();
    const shared = createMockRedis();
    dedicated.redis.quit.mockResolvedValue('OK');

    await new RedisCacheService(dedicated.redis, true).onModuleDestroy();
    await new RedisCacheService(shared.redis, false).onModuleDestroy();

    expect(dedicated.redis.quit).toHaveBeenCalledTimes(1);
    expect(shared.redis.quit).not.toHaveBeenCalled();
  });
});
