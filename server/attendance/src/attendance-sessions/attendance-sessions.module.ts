import { Module } from '@nestjs/common';
import { AttendanceSessionsService } from './attendance-sessions.service';
import { AttendanceSessionsController } from './attendance-sessions.controller';
import { UsersModule } from '../users/users.module';
import { AttendanceRecordModule } from '../attendance-record/attendance-record.module';
import { PrismaAttendanceSessionRepository } from './repositories/prisma-attendance-session.repository';
import { ATTENDANCE_SESSION_REPOSITORY } from './attendance-session.token';
import { AttendanceSessionQueryService } from './attendance-session-query.service';
import { GeoModule } from '../geo/geo.module';
import { LecturerLocationVerificationController } from './lecturer-location-verification.controller';
import { LecturerLocationVerificationService } from './lecturer-location-verification.service';
import { SessionFlushReconcilerService } from './session-flush-reconciler.service';
import { RedisModule } from '../redis/redis.module';
import { DynamicQrService } from './dynamic-qr.service';
import { DynamicBleBeaconService } from './dynamic-ble-beacon.service';

@Module({
  imports: [UsersModule, AttendanceRecordModule, GeoModule, RedisModule],
  controllers: [
    AttendanceSessionsController,
    LecturerLocationVerificationController,
  ],
  providers: [
    AttendanceSessionsService,
    {
      provide: ATTENDANCE_SESSION_REPOSITORY,
      useClass: PrismaAttendanceSessionRepository,
    },
    AttendanceSessionQueryService,
    LecturerLocationVerificationService,
    SessionFlushReconcilerService,
    DynamicQrService,
    DynamicBleBeaconService,
  ],
  exports: [
    AttendanceSessionsService,
    DynamicQrService,
    DynamicBleBeaconService,
  ],
})
export class AttendanceSessionsModule {}
