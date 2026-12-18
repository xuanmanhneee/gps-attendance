import { Module } from '@nestjs/common';
import { InMemoryRecordStore } from './infra/in-memory-record.repository';
import {
  ATTEMPT_REPOSITORY,
  RECORD_BUFFER,
  RECORD_REPOSITORY,
  DEVICE_USAGE_REPOSITORY,
} from './record.token';
import { RecordsService } from './records.service';
import { PrismaRecordRepository } from './infra/redis/prisma-record.repository';
import { RedisCheckInAttemptRepository } from '#check-in/infra/redis/redis-check-in-attempt.repository';
import { RedisCheckInDeviceUsageRepository } from '#check-in/infra/redis/redis-check-in-device-usage.repository';
import { RedisRecordBuffer } from './infra/redis/redis-record.buffer';
import { RedisModule } from '#redis/redis.module';

@Module({
  imports: [RedisModule],

  providers: [
    InMemoryRecordStore,
    RecordsService,
    {
      provide: RECORD_REPOSITORY,
      useClass: PrismaRecordRepository,
    },

    {
      provide: RECORD_BUFFER,
      useClass: RedisRecordBuffer,
    },

    {
      provide: ATTEMPT_REPOSITORY,
      useClass: RedisCheckInAttemptRepository,
    },

    {
      provide: DEVICE_USAGE_REPOSITORY,
      useClass: RedisCheckInDeviceUsageRepository,
    },
  ],

  exports: [RecordsService],
})
export class RecordsModule {}
