import { Module } from '@nestjs/common';

import { DeviceTrustModule } from '../device-trust/device-trust.module';
import { SessionsModule } from '../sessions/sessions.module';
import { CheckInValidationModule } from '../check-in-validation/check-in-validation.module';

import { CheckInController } from './check-in.controller';
import { CheckInService } from './check-in.service';
import { RecordsModule } from '../records/records.module';
import {
  ATTENDANCE_CHECK_IN_ATTEMPT_REPOSITORY,
  ATTENDANCE_CHECK_IN_DEVICE_USAGE_REPOSITORY,
} from './attendance-check-in.token';
import { AttemptCheck } from './checks/attempt.check';
import { RedisAttendanceCheckInAttemptRepository } from './infra/redis/redis-attendance-checkin-attempt.repository';
import { RedisModule } from '../redis/redis.module';
import { UsersModule } from '../users/users.module';
import { LoggingModule } from '../common/logging/logging.module';
import { ReviewsModule } from '../reviews/reviews.module';
import { IntegrityModule } from '../integrity/integrity.module';
import { DeviceCheck } from './checks/device.check';
import { RedisAttendanceCheckInDeviceUsageRepository } from './infra/redis/redis-attendance-checkin-device-usage.repository';
import { ChallengeService } from './signals/challenge.service';
import { CheckInSignalsService } from './signals/check-in-signals.service';
import { DeviceHistoryService } from './signals/device-history.service';

@Module({
  imports: [
    DeviceTrustModule,
    SessionsModule,
    CheckInValidationModule,
    RecordsModule,
    RedisModule,
    UsersModule,
    LoggingModule,
    ReviewsModule,
    IntegrityModule,
  ],
  providers: [
    CheckInService,
    {
      provide: ATTENDANCE_CHECK_IN_ATTEMPT_REPOSITORY,
      useClass: RedisAttendanceCheckInAttemptRepository,
    },
    AttemptCheck,
    DeviceCheck,
    {
      provide: ATTENDANCE_CHECK_IN_DEVICE_USAGE_REPOSITORY,
      useClass: RedisAttendanceCheckInDeviceUsageRepository,
    },
    ChallengeService,
    DeviceHistoryService,
    CheckInSignalsService,
  ],

  controllers: [CheckInController],
})
export class CheckInModule {}
