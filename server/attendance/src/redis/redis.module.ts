// src/redis/redis.module.ts
import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { RedisService } from './redis.service';
import { RedisCacheService } from './redis-cache.service';
import { createRedisConnectionOptions } from './redis-connection-options';

@Global()
@Module({
  providers: [
    {
      provide: 'REDIS',
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const options = createRedisConnectionOptions({
          host: configService.get<string>('REDIS_HOST'),
          port: configService.get<string>('REDIS_PORT'),
          password: configService.get<string>('REDIS_PASSWORD'),
          sentinels: configService.get<string>('REDIS_SENTINELS'),
          masterName: configService.get<string>('REDIS_MASTER_NAME'),
          sentinelPassword: configService.get<string>(
            'REDIS_SENTINEL_PASSWORD',
          ),
        });
        const redis = new Redis(options);
        const logger = new Logger('Redis');
        const connectionTarget = options.sentinels
          ? `Sentinel master ${options.name}`
          : `${options.host}:${options.port}`;

        redis.on('error', (error) => {
          logger.warn(
            `Redis unavailable at ${connectionTarget}: ${error.message}`,
          );
        });

        return redis;
      },
    },
    {
      provide: 'REDIS_CACHE_IS_DEDICATED',
      inject: [ConfigService],
      useFactory: (configService: ConfigService) =>
        Boolean(configService.get<string>('REDIS_CACHE_HOST')?.trim()),
    },
    {
      provide: 'REDIS_CACHE',
      inject: [ConfigService, 'REDIS'],
      useFactory: (configService: ConfigService, primaryRedis: Redis) => {
        const cacheHost = configService.get<string>('REDIS_CACHE_HOST')?.trim();
        if (!cacheHost) return primaryRedis;

        const cacheOptions = createRedisConnectionOptions({
          host: cacheHost,
          port: configService.get<string>('REDIS_CACHE_PORT') ?? '6379',
          password: configService.get<string>('REDIS_CACHE_PASSWORD'),
        });
        const cacheRedis = new Redis(cacheOptions);
        const logger = new Logger('RedisCache');
        cacheRedis.on('error', (error) => {
          logger.warn(
            `Redis cache unavailable at ${cacheOptions.host}:${cacheOptions.port}: ${error.message}`,
          );
        });
        return cacheRedis;
      },
    },
    RedisService,
    RedisCacheService,
  ],
  exports: [RedisService, RedisCacheService],
})
export class RedisModule {}
