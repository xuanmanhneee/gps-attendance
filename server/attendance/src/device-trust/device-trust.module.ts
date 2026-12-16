import { Module } from '@nestjs/common';
import { DeviceTrustController } from './device-trust.controller';
import { MyDeviceController } from './my-device.controller';
import { DeviceBindingService } from './device-binding.service';
import { DeviceTrustService } from './device-trust.service';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [RedisModule],
  controllers: [DeviceTrustController, MyDeviceController],
  providers: [DeviceBindingService, DeviceTrustService],
  exports: [DeviceBindingService, DeviceTrustService],
})
export class DeviceTrustModule {}
