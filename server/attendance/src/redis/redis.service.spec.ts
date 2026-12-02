import { RedisService } from './redis.service';

describe('RedisService pipeline reads', () => {
  it('executes grouped GET and EXISTS reads in a single pipeline', async () => {
    const pipeline = {
      get: jest.fn().mockReturnThis(),
      exists: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        [null, 'cached-context'],
        [null, 1],
      ]),
    };
    const redis = { pipeline: jest.fn().mockReturnValue(pipeline) };
    const service = new RedisService(redis as never);

    await expect(
      service.pipelineRead([
        { type: 'get', key: 'context' },
        { type: 'exists', key: 'marker' },
      ]),
    ).resolves.toEqual(['cached-context', 1]);

    expect(redis.pipeline).toHaveBeenCalledTimes(1);
    expect(pipeline.get).toHaveBeenCalledWith('context');
    expect(pipeline.exists).toHaveBeenCalledWith('marker');
    expect(pipeline.exec).toHaveBeenCalledTimes(1);
  });

  it('surfaces individual Redis command errors', async () => {
    const pipeline = {
      get: jest.fn().mockReturnThis(),
      exists: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([[new Error('connection failed'), null]]),
    };
    const service = new RedisService(
      { pipeline: jest.fn().mockReturnValue(pipeline) } as never,
    );

    await expect(
      service.pipelineRead([{ type: 'get', key: 'context' }]),
    ).rejects.toThrow('Redis read pipeline command 0 failed');
  });

  it('checks token and JTI blacklists together', async () => {
    const pipeline = {
      get: jest.fn().mockReturnThis(),
      exists: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        [null, 0],
        [null, 1],
      ]),
    };
    const service = new RedisService(
      { pipeline: jest.fn().mockReturnValue(pipeline) } as never,
    );

    await expect(
      service.areTokensBlacklisted([
        { token: 'access-token', namespace: 'token' },
        { token: 'session-jti', namespace: 'jti' },
      ]),
    ).resolves.toEqual([false, true]);

    expect(pipeline.exists).toHaveBeenNthCalledWith(
      1,
      'bl:token:access-token',
    );
    expect(pipeline.exists).toHaveBeenNthCalledWith(
      2,
      'bl:jti:session-jti',
    );
  });
});
