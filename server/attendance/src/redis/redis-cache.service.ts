import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import type { RedisPipelineReadCommand } from './redis.service';

/**
 * Kết nối Redis chuyên cho Cache đọc (tách khỏi Redis chính chứa queue/lock/OTP/rate-limit).
 * Khi không cấu hình `REDIS_CACHE_HOST`, provider trong `RedisModule` tự fallback về Redis chính.
 * Mọi key đặt tại đây bắt buộc có thể tái tạo từ PostgreSQL (phù hợp policy `allkeys-lru`).
 */
@Injectable()
export class RedisCacheService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisCacheService.name);

  constructor(
    @Inject('REDIS_CACHE') private readonly redis: Redis,
    @Inject('REDIS_CACHE_IS_DEDICATED') private readonly isDedicated: boolean,
  ) {}

  get isDedicatedCache(): boolean {
    return this.isDedicated;
  }

  get(key: string): Promise<string | null> {
    return this.redis.get(key);
  }

  async set(
    key: string,
    value: string,
    options?: number | { ttlSec?: number; ifNotExists?: boolean },
  ): Promise<string | null> {
    const normalized =
      typeof options === 'number' ? { ttlSec: options } : (options ?? {});
    const { ttlSec, ifNotExists } = normalized;

    try {
      if (ttlSec !== undefined && ifNotExists) {
        return await this.redis.set(key, value, 'EX', ttlSec, 'NX');
      }
      if (ttlSec !== undefined) {
        return await this.redis.set(key, value, 'EX', ttlSec);
      }
      if (ifNotExists) {
        return await this.redis.set(key, value, 'NX');
      }
      return await this.redis.set(key, value);
    } catch (error) {
      this.logger.warn(
        `Redis cache set error for key ${key}: ${(error as Error).message}`,
      );
      return null;
    }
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
      throw new Error('Redis cache read pipeline returned an unexpected result count');
    }

    return results.map(([error, result], index) => {
      if (error) {
        throw new Error(`Redis cache read pipeline command ${index} failed`, {
          cause: error,
        });
      }
      if (
        result !== null &&
        typeof result !== 'string' &&
        typeof result !== 'number'
      ) {
        throw new Error(`Redis cache read pipeline command ${index} returned an invalid value`);
      }
      return result;
    });
  }

  ttl(key: string): Promise<number> {
    return this.redis.ttl(key);
  }

  eval(script: string, keys: string[], args: string[]): Promise<unknown> {
    return this.redis.eval(script, keys.length, ...keys, ...args);
  }

  async del(key: string): Promise<number> {
    try {
      return await this.redis.del(key);
    } catch (error) {
      this.logger.warn(
        `Redis cache del error for key ${key}: ${(error as Error).message}`,
      );
      return 0;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.isDedicated) return;
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect();
    }
  }
}
