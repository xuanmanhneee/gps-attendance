import {
  createRedisConnectionOptions,
  parseRedisSentinels,
} from './redis-connection-options';

describe('Redis connection options', () => {
  it('preserves the standalone defaults and host/port configuration', () => {
    expect(createRedisConnectionOptions({})).toEqual({
      host: '127.0.0.1',
      port: 6379,
    });
    expect(
      createRedisConnectionOptions({
        host: 'redis.internal',
        port: '6380',
        password: 'redis-password',
      }),
    ).toEqual({
      host: 'redis.internal',
      port: 6380,
      password: 'redis-password',
    });
  });

  it('parses Sentinel nodes and configures the master and Sentinel passwords', () => {
    expect(
      parseRedisSentinels('sentinel-a:26379, [2001:db8::1]:26380'),
    ).toEqual([
      { host: 'sentinel-a', port: 26379 },
      { host: '2001:db8::1', port: 26380 },
    ]);
    expect(
      createRedisConnectionOptions({
        sentinels: 'sentinel-a:26379,sentinel-b:26379',
        masterName: 'mymaster',
        password: 'redis-password',
        sentinelPassword: 'sentinel-password',
      }),
    ).toEqual({
      name: 'mymaster',
      sentinels: [
        { host: 'sentinel-a', port: 26379 },
        { host: 'sentinel-b', port: 26379 },
      ],
      password: 'redis-password',
      sentinelPassword: 'sentinel-password',
    });
  });

  it('rejects invalid endpoints and missing Sentinel master names', () => {
    expect(() => parseRedisSentinels('sentinel-a:0')).toThrow(
      'Redis Sentinel port must be an integer between 1 and 65535',
    );
    expect(() =>
      createRedisConnectionOptions({ sentinels: 'sentinel-a:26379' }),
    ).toThrow('REDIS_MASTER_NAME is required when using Redis Sentinel');
  });
});
