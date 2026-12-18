import { DeviceTrustModule } from '../device-trust/device-trust.module';
import { Module } from '@nestjs/common';
import { SessionsService } from './sessions.service';
import { SessionsController } from './sessions.controller';
import { AnalyticsModule } from '../analytics/analytics.module';
import { GeoModule } from '../geo/geo.module';
import { UsersModule } from '../users/users.module';
import { LoggingModule } from '../common/logging/logging.module';
import { RecordsModule } from '../records/records.module';
import { RedisModule } from '#redis/redis.module';
import { JobSchedulerModule } from '#job-scheduler/job-scheduler.module';
import { SESSION_REPOSITORY } from './session.repository.token';
import { SessionQueryService } from './session-query.service';
import { PrismaSessionRepository } from './infra/prisma/prisma-session.repository';
import { ReviewsModule } from '../reviews/reviews.module';

@Module({
  imports: [
    AnalyticsModule,
    DeviceTrustModule,
    RedisModule,
    JobSchedulerModule,
    UsersModule,
    GeoModule,
    RecordsModule,
    ReviewsModule,
    LoggingModule,
  ],

  controllers: [SessionsController],
  providers: [
    SessionsService,
    {
      provide: SESSION_REPOSITORY,
      useClass: PrismaSessionRepository,
    },
    SessionQueryService,
  ],
  exports: [SessionsService],
})
export class SessionsModule {}
