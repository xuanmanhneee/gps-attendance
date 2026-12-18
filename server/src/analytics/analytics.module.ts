import { LiveAttendanceSource } from './infra/redis/live-attendance-source';
import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { ATTENDANCE_ANALYTICS_REPOSITORY } from './attendance-analytics.repository.token';
import { PrismaAttendanceAnalyticsRepository } from './infra/prisma/prisma-attendance-analytics.repository';
@Module({
  controllers: [AnalyticsController],
  exports: [AnalyticsService],
  providers: [
    LiveAttendanceSource,
    AnalyticsService,
    {
      provide: ATTENDANCE_ANALYTICS_REPOSITORY,
      useClass: PrismaAttendanceAnalyticsRepository,
    },
  ],
})
export class AnalyticsModule {}
