import { Module } from '@nestjs/common';

import { CheckInValidationService } from './check-in-validation.service';
import { AccuracyCheck } from './checks/accuracy.check';
import { MockLocationCheck } from './checks/mock-location.check';
import { LocationCheck } from './checks/location.check';
import { LocationTimestampCheck } from './checks/location-timestamp.check';
import { GeoModule } from '../geo/geo.module';

@Module({
  imports: [GeoModule],
  providers: [
    CheckInValidationService,
    AccuracyCheck,
    MockLocationCheck,
    LocationCheck,
    LocationTimestampCheck,
  ],
  exports: [CheckInValidationService],
})
export class CheckInValidationModule {}
