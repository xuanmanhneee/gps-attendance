import type { RedisOptions } from 'ioredis';

export interface RedisConnectionConfig {
  host?: string;
  port?: string;
  password?: string;
  sentinels?: string;
  masterName?: string;
  sentinelPassword?: string;
}

function parsePort(value: string, field: string): number {
  const port = Number(value);
  if (
    !/^\d+$/.test(value) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65_535
  ) {
    throw new Error(`${field} must be an integer between 1 and 65535`);
  }
  return port;
}

export function parseRedisSentinels(
  value: string,
): Array<{ host: string; port: number }> {
  const endpoints = value.split(',').map((endpoint) => endpoint.trim());
  if (endpoints.some((endpoint) => endpoint.length === 0)) {
    throw new Error('REDIS_SENTINELS must be a comma-separated host:port list');
  }

  return endpoints.map((endpoint) => {
    const match = /^(?:\[([^\]]+)\]|([^\s:,]+)):(\d+)$/.exec(endpoint);
    if (!match) {
      throw new Error(`Invalid Redis Sentinel endpoint: ${endpoint}`);
    }

    return {
      host: match[1] ?? match[2],
      port: parsePort(match[3], 'Redis Sentinel port'),
    };
  });
}

export function createRedisConnectionOptions(
  config: RedisConnectionConfig,
): RedisOptions {
  const sentinelList = config.sentinels?.trim();
  if (sentinelList) {
    const masterName = config.masterName?.trim();
    if (!masterName) {
      throw new Error(
        'REDIS_MASTER_NAME is required when using Redis Sentinel',
      );
    }

    return {
      name: masterName,
      sentinels: parseRedisSentinels(sentinelList),
      ...(config.password ? { password: config.password } : {}),
      ...(config.sentinelPassword
        ? { sentinelPassword: config.sentinelPassword }
        : {}),
    };
  }

  const host = config.host?.trim() || '127.0.0.1';
  return {
    host,
    port: parsePort(config.port?.trim() || '6379', 'REDIS_PORT'),
    ...(config.password ? { password: config.password } : {}),
  };
}
