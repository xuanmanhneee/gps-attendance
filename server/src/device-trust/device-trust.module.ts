import { DeviceHistoryService } from '../check-in/signals/device-history.service';
import { Module } from '@nestjs/common';
import { DeviceRegistrationController } from './device-registration.controller';
import { ChallengeService } from '../check-in/signals/challenge.service';
import { RedisModule } from '../redis/redis.module';
import { PrismaModule } from '../prisma/prisma.module';
import { DeviceTrustService } from './device-trust.service';
import { DeviceTrustController } from './device-trust.controller';
import { DEVICE_TRUST_REPOSITORY } from './device-trust.repository.token';
import { PrismaDeviceTrustRepository } from './repositories/prisma-device-trust.repository';

@Module({
  imports: [PrismaModule, RedisModule],
  controllers: [DeviceTrustController, DeviceRegistrationController],
  providers: [
    DeviceHistoryService,
    ChallengeService,
    DeviceTrustService,
    { provide: DEVICE_TRUST_REPOSITORY, useClass: PrismaDeviceTrustRepository },
  ],
  exports: [DeviceTrustService, ChallengeService, DeviceHistoryService],
})
export class DeviceTrustModule {}
