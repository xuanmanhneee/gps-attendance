import { Module } from '@nestjs/common';

import { AttendanceValidationService } from './attendance-validation.service';
import { AccuracyCheck } from './checks/accuracy.check';
import { MockLocationCheck } from './checks/mock-location.check';
import { LocationCheck } from './checks/location.check';
import { LocationTimestampCheck } from './checks/location-timestamp.check';
import { GeoModule } from '../geo/geo.module';

@Module({
  imports: [GeoModule],
  providers: [
    AttendanceValidationService,
    AccuracyCheck,
    MockLocationCheck,
    LocationCheck,
    LocationTimestampCheck,
  ],
  exports: [AttendanceValidationService],
})
export class AttendanceValidationModule {}
