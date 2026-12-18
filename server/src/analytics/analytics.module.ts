import { LiveRecordSource } from './infra/redis/live-record-source';
import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { ANALYTICS_REPOSITORY } from './analytics.repository.token';
import { PrismaAnalyticsRepository } from './infra/prisma/prisma-analytics.repository';
@Module({
  controllers: [AnalyticsController],
  exports: [AnalyticsService],
  providers: [
    LiveRecordSource,
    AnalyticsService,
    {
      provide: ANALYTICS_REPOSITORY,
      useClass: PrismaAnalyticsRepository,
    },
  ],
})
export class AnalyticsModule {}
