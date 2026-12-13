import { Module } from '@nestjs/common';

import { AttendanceSessionsModule } from '../attendance-sessions/attendance-sessions.module';
import { AttendanceValidationModule } from '../attendance-validation/attendance-validation.module';

import { AttendanceCheckInController } from './attendance-check-in.controller';
import { AttendanceCheckInService } from './attendance-check-in.service';
import { AttendanceRecordModule } from '../attendance-record/attendance-record.module';
import {
  ATTENDANCE_CHECK_IN_ATTEMPT_REPOSITORY,
  ATTENDANCE_CHECK_IN_DEVICE_USAGE_REPOSITORY,
} from './attendance-check-in.token';
import { AttemptCheck } from './checks/attempt.check';
import { RedisAttendanceCheckInAttemptRepository } from './infra/redis/redis-attendance-checkin-attempt.repository';
import { RedisModule } from '../redis/redis.module';
import { UsersModule } from '../users/users.module';
import { LoggingModule } from '../common/logging/logging.module';
import { AttendanceReviewModule } from '../attendance-review/attendance-review.module';
import { IntegrityModule } from '../integrity/integrity.module';
import { DeviceCheck } from './checks/device.check';
import { RedisAttendanceCheckInDeviceUsageRepository } from './infra/redis/redis-attendance-checkin-device-usage.repository';
import { ChallengeService } from './signals/challenge.service';
import { CheckInSignalsService } from './signals/check-in-signals.service';
import { DeviceHistoryService } from './signals/device-history.service';

@Module({
  imports: [
    AttendanceSessionsModule,
    AttendanceValidationModule,
    AttendanceRecordModule,
    RedisModule,
    UsersModule,
    LoggingModule,
    AttendanceReviewModule,
    IntegrityModule,
  ],
  providers: [
    AttendanceCheckInService,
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

  controllers: [AttendanceCheckInController],
  exports: [AttendanceCheckInService],
})
export class AttendanceCheckInModule {}
