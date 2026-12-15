import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { DeviceTrustService } from './device-trust.service';
import { DeviceTrustController } from './device-trust.controller';
import { DEVICE_TRUST_REPOSITORY } from './device-trust.repository.token';
import { PrismaDeviceTrustRepository } from './repositories/prisma-device-trust.repository';

@Module({
  imports: [PrismaModule],
  controllers: [DeviceTrustController],
  providers: [
    DeviceTrustService,
    { provide: DEVICE_TRUST_REPOSITORY, useClass: PrismaDeviceTrustRepository },
  ],
  exports: [DeviceTrustService],
})
export class DeviceTrustModule {}
