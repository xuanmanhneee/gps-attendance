import { Module } from '@nestjs/common';
import { RecordsModule } from '../records/records.module';
import { DeviceRegistrationController } from './device-registration.controller';
import { ChallengeService } from '../check-in/signals/challenge.service';
import { RedisModule } from '../redis/redis.module';
import { PrismaModule } from '../prisma/prisma.module';
import { DeviceTrustService } from './device-trust.service';
import { DeviceTrustController } from './device-trust.controller';
import { DEVICE_TRUST_REPOSITORY } from './device-trust.repository.token';
import { PrismaDeviceTrustRepository } from './repositories/prisma-device-trust.repository';

@Module({
  imports: [PrismaModule, RedisModule, RecordsModule],
  controllers: [DeviceTrustController, DeviceRegistrationController],
  providers: [
    ChallengeService,
    DeviceTrustService,
    { provide: DEVICE_TRUST_REPOSITORY, useClass: PrismaDeviceTrustRepository },
  ],
  exports: [DeviceTrustService, ChallengeService],
})
export class DeviceTrustModule {}
