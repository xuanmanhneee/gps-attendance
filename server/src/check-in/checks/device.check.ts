import { Inject, Injectable } from '@nestjs/common';

import { CHECK_IN_DEVICE_USAGE_REPOSITORY } from '../check-in.token';
import { ICheckInDeviceUsageRepository } from '../repositories/check-in-device-usage.repository';

@Injectable()
export class DeviceCheck {
  constructor(
    @Inject(CHECK_IN_DEVICE_USAGE_REPOSITORY)
    private readonly deviceUsageRepository: ICheckInDeviceUsageRepository,
  ) {}

  async evaluate(input: {
    sessionId: number;
    deviceId: string;
    userId: number;
  }): Promise<{ isDuplicate: boolean }> {
    const isUsed = await this.deviceUsageRepository.isUsed(
      input.sessionId,
      input.deviceId,
      input.userId,
    );

    return {
      isDuplicate: isUsed,
    };
  }
}
