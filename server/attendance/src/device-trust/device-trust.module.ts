import { Module } from '@nestjs/common';
import { DeviceTrustController } from './device-trust.controller';
import { MyDeviceController } from './my-device.controller';
import { DeviceBindingService } from './device-binding.service';
import { DeviceTrustService } from './device-trust.service';
import { RedisModule } from '../redis/redis.module';
import { DeviceBindingRequestController } from './device-binding-request.controller';
import { AdminDeviceBindingRequestController } from './admin-device-binding-request.controller';
import { DeviceBindingRequestService } from './device-binding-request.service';
import { SectionDeviceTrustController } from './section-device-trust.controller';
import { OrganizerDeviceSummaryController } from './organizer-device-summary.controller';

@Module({
  imports: [RedisModule],
  controllers: [
    DeviceTrustController,
    MyDeviceController,
    DeviceBindingRequestController,
    AdminDeviceBindingRequestController,
    SectionDeviceTrustController,
    OrganizerDeviceSummaryController,
  ],
  providers: [
    DeviceBindingService,
    DeviceTrustService,
    DeviceBindingRequestService,
  ],
  exports: [
    DeviceBindingService,
    DeviceTrustService,
    DeviceBindingRequestService,
  ],
})
export class DeviceTrustModule {}
