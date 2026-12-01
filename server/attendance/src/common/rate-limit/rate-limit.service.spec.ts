import { RateLimitService } from './rate-limit.service';

describe('RateLimitService', () => {
  const redisService = { eval: jest.fn() };
  const service = new RateLimitService(redisService as never);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('updates multiple buckets atomically with a single Redis script', async () => {
    redisService.eval.mockResolvedValue([6, 58, 2, 58]);

    await expect(
      service.allowRequests([
        { key: 'user:4', limit: 5, ttlSeconds: 60 },
        { key: 'device:4:phone', limit: 5, ttlSeconds: 60 },
      ]),
    ).resolves.toEqual([
      { allowed: false, remaining: 0, resetInSec: 58, current: 6 },
      { allowed: true, remaining: 3, resetInSec: 58, current: 2 },
    ]);

    expect(redisService.eval).toHaveBeenCalledTimes(1);
    expect(redisService.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('INCR', key)"),
      ['rate_limit:user:4', 'rate_limit:device:4:phone'],
      ['5', '60', '5', '60'],
    );
  });

  it('surfaces malformed Redis results instead of allowing the request', async () => {
    redisService.eval.mockResolvedValue(null);

    await expect(service.allowRequest('user:4', 5, 60)).rejects.toThrow(
      'Unexpected Redis rate-limit response',
    );
  });
});
