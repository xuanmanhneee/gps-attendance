// src/redis/redis.module.ts
import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { RedisService } from './redis.service';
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
    RedisService,
  ],
  exports: [RedisService],
})
export class RedisModule {}
