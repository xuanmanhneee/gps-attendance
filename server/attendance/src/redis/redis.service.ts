// src/redis/redis.service.ts
import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

export type RedisPipelineReadCommand =
  | { type: 'get'; key: string }
  | { type: 'exists'; key: string };

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);

  constructor(@Inject('REDIS') private readonly redis: Redis) {}

  get(key: string): Promise<string | null> {
    return this.redis.get(key);
  }

  set(
    key: string,
    value: string,
    options?: { ttlSec?: number; ifNotExists?: boolean },
  ): Promise<string | null> {
    const { ttlSec, ifNotExists } = options ?? {};

    if (ttlSec !== undefined && ifNotExists) {
      return this.redis.set(key, value, 'EX', ttlSec, 'NX');
    }
    if (ttlSec !== undefined) {
      return this.redis.set(key, value, 'EX', ttlSec);
    }
    if (ifNotExists) {
      return this.redis.set(key, value, 'NX');
    }
    return this.redis.set(key, value);
  }

  async del(key: string): Promise<number> {
    try {
      return this.redis.del(key);
    } catch (err) {
      this.logger.warn(`Redis del error for key ${key}: ${(err as Error).message}`);
      return 0;
    }
  }

  exists(key: string): Promise<number> {
    return this.redis.exists(key);
  }

  async pipelineRead(
    commands: RedisPipelineReadCommand[],
  ): Promise<Array<string | null | number>> {
    if (commands.length === 0) return [];

    const pipeline = this.redis.pipeline();
    for (const command of commands) {
      if (command.type === 'get') {
        pipeline.get(command.key);
      } else {
        pipeline.exists(command.key);
      }
    }

    const results = await pipeline.exec();
    if (!results || results.length !== commands.length) {
      throw new Error('Redis read pipeline returned an unexpected result count');
    }

    return results.map(([error, result], index) => {
      if (error) {
        throw new Error(`Redis read pipeline command ${index} failed`, {
          cause: error,
        });
      }
      if (
        result !== null &&
        typeof result !== 'string' &&
        typeof result !== 'number'
      ) {
        throw new Error(`Redis read pipeline command ${index} returned an invalid value`);
      }
      return result;
    });
  }

  expire(key: string, ttlSec: number): Promise<number> {
    return this.redis.expire(key, ttlSec);
  }

  ttl(key: string): Promise<number> {
    return this.redis.ttl(key);
  }

  incr(key: string): Promise<number> {
    return this.redis.incr(key);
  }

  async setMany(
    entries: Array<{ key: string; value: string }>,
    ttlSec?: number,
  ): Promise<void> {
    if (entries.length === 0) return;
    const pipeline = this.redis.pipeline();
    for (const entry of entries) {
      if (ttlSec !== undefined) {
        pipeline.set(entry.key, entry.value, 'EX', ttlSec);
      } else {
        pipeline.set(entry.key, entry.value);
      }
    }
    const results = await pipeline.exec();
    if (!results || results.some(([error]) => error !== null)) {
      throw new Error('Failed to write Redis cache entries');
    }
  }

  hget(key: string, field: string): Promise<string | null> {
    return this.redis.hget(key, field);
  }

  hset(key: string, field: string, value: string): Promise<number> {
    return this.redis.hset(key, field, value);
  }

  hsetnx(key: string, field: string, value: string): Promise<number> {
    return this.redis.hsetnx(key, field, value);
  }

  hdel(key: string, field: string): Promise<number> {
    return this.redis.hdel(key, field);
  }

  hgetall(key: string): Promise<Record<string, string>> {
    return this.redis.hgetall(key);
  }

  zcard(key: string): Promise<number> {
    return this.redis.zcard(key);
  }

  smembers(key: string): Promise<string[]> {
    return this.redis.smembers(key);
  }

  sadd(key: string, ...members: string[]): Promise<number> {
    return this.redis.sadd(key, ...members);
  }

  eval(script: string, keys: string[], args: string[]): Promise<unknown> {
    return this.redis.eval(script, keys.length, ...keys, ...args);
  }

  scan(
    cursor: string,
    matchPattern: string,
    count: number,
  ): Promise<[string, string[]]> {
    return this.redis.scan(cursor, 'MATCH', matchPattern, 'COUNT', count);
  }

  zadd(key: string, score: number, member: string): Promise<number> {
    return this.redis.zadd(key, score, member);
  }

  zrem(key: string, member: string): Promise<number> {
    return this.redis.zrem(key, member);
  }

  zrangebyscore(
    key: string,
    min: number | '-inf',
    max: number | '+inf',
    limitOffset: number,
    limitCount: number,
  ): Promise<string[]> {
    return this.redis.zrangebyscore(
      key,
      min,
      max,
      'LIMIT',
      limitOffset,
      limitCount,
    );
  }

  async setJson(key: string, value: object, ttlSec?: number) {
    try {
      const raw = JSON.stringify(value);
      if (ttlSec) await this.redis.set(key, raw, 'EX', ttlSec);
      else await this.redis.set(key, raw);
    } catch (err) {
      this.logger.warn(`Redis setJson error for key ${key}: ${(err as Error).message}`);
    }
  }

  async getJson<T>(key: string): Promise<T | null> {
    try {
      const raw = await this.redis.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch (err) {
      this.logger.warn(`Redis getJson error for key ${key}: ${(err as Error).message}`);
      return null;
    }
  }

  async setBlacklistToken(
    token: string,
    ttlSec = 86400,
    namespace: 'token' | 'jti' | 'session' = 'token',
  ): Promise<void> {
    await this.redis.set(`bl:${namespace}:${token}`, '1', 'EX', ttlSec);
  }

  async isTokenBlacklisted(
    token: string,
    namespace: 'token' | 'jti' | 'session' = 'token',
  ): Promise<boolean> {
    const exists = await this.redis.exists(`bl:${namespace}:${token}`);
    return exists === 1;
  }

  async areTokensBlacklisted(
    tokens: Array<{ token: string; namespace: 'token' | 'jti' | 'session' }>,
  ): Promise<boolean[]> {
    const results = await this.pipelineRead(
      tokens.map(({ token, namespace }) => ({
        type: 'exists' as const,
        key: `bl:${namespace}:${token}`,
      })),
    );
    return results.map((result) => result === 1);
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.redis.quit();
    } catch {
      // ignore
    }
  }
}
