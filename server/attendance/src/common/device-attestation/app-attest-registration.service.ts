import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { AttendanceCheckInErrorCode } from '@gps-attendance/shared';
import { DeviceTrustErrorCode } from '@gps-attendance/shared';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { deviceTrustCacheKey } from '../../device-trust/device-trust-cache';
import { DeviceAttestationService } from './device-attestation.service';
import { appAttestCacheKey, CachedAppAttestKey } from './app-attest-cache';
import { DeviceAttestationChallengeService } from '../../attendance-check-in/device-attestation-challenge.service';
import { DeviceBindingService } from '../../device-trust/device-binding.service';
import { AppAttestRegistrationRequest } from '@gps-attendance/shared';

const CONSUME_APP_ATTEST_COUNTER_SCRIPT = `
local value = redis.call('GET', KEYS[1])
if not value then
  return -1
end
local key = cjson.decode(value)
if key.keyId ~= ARGV[1] then
  return -1
end
local counter = tonumber(key.counter or '0')
local nextCounter = tonumber(ARGV[2])
if nextCounter <= counter then
  return 0
end
key.counter = nextCounter
redis.call('SET', KEYS[1], cjson.encode(key))
return 1
`;

@Injectable()
export class AppAttestRegistrationService {
  constructor(
    private readonly attestationService: DeviceAttestationService,
    private readonly challengeService: DeviceAttestationChallengeService,
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly deviceBindingService: DeviceBindingService,
  ) {}

  async register(
    userId: number,
    dto: AppAttestRegistrationRequest,
  ): Promise<{ keyId: string; verdict: 'APP_ATTEST_REGISTERED' }> {
    const verification = await this.attestationService.verify(
      'ios',
      null,
      dto.nonce,
      {
        keyId: dto.keyId,
        attestationObject: dto.attestationObject,
      },
    );
    if (!verification.isValid || !verification.publicKeyPem) {
      throw new BadRequestException({
        code: AttendanceCheckInErrorCode.APP_ATTEST_INVALID,
        message: 'Apple App Attest registration proof is invalid',
      });
    }

    const challengeConsumed = await this.challengeService.consume(
      userId,
      dto.sessionId,
      dto.deviceId,
      dto.nonce,
    );
    if (!challengeConsumed) {
      throw new BadRequestException({
        code: AttendanceCheckInErrorCode.ATTESTATION_CHALLENGE_INVALID,
        message: 'Apple App Attest challenge is invalid or already used',
      });
    }

    const binding = await this.deviceBindingService.ensureBinding({
      userId,
      deviceId: dto.deviceId,
      platform: 'ios',
      model: dto.model,
    });
    if (!binding.allowed) {
      throw new ConflictException({
        code:
          binding.reason === 'DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT'
            ? DeviceTrustErrorCode.DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT
            : DeviceTrustErrorCode.ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN,
        message:
          binding.reason === 'DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT'
            ? 'This device is assigned to another account'
            : 'This account is already bound to another device',
      });
    }

    const key: CachedAppAttestKey = {
      keyId: verification.keyId ?? dto.keyId,
      publicKeyPem: verification.publicKeyPem,
      counter: verification.counter ?? 0,
    };
    const inserted = await this.prisma.registeredDevice.createMany({
      data: [
        {
          userId,
          deviceId: dto.deviceId,
          platform: 'ios',
          model: dto.model,
          trustStatus: 'UNVERIFIED',
          appAttestKeyId: key.keyId,
          appAttestPublicKey: key.publicKeyPem,
          appAttestCounter: BigInt(verification.counter ?? 0),
        },
      ],
      skipDuplicates: true,
    });

    if (inserted.count === 0) {
      const claimed = await this.prisma.registeredDevice.updateMany({
        where: {
          userId,
          deviceId: dto.deviceId,
          isActive: true,
          appAttestKeyId: null,
        },
        data: {
          platform: 'ios',
          model: dto.model,
          appAttestKeyId: key.keyId,
          appAttestPublicKey: key.publicKeyPem,
          appAttestCounter: BigInt(verification.counter ?? 0),
        },
      });

      if (claimed.count === 0) {
        const existing = await this.prisma.registeredDevice.findUnique({
          where: { userId_deviceId: { userId, deviceId: dto.deviceId } },
          select: { appAttestKeyId: true, appAttestPublicKey: true },
        });
        if (
          existing?.appAttestKeyId !== key.keyId ||
          existing.appAttestPublicKey !== key.publicKeyPem
        ) {
          throw new ConflictException({
            code: AttendanceCheckInErrorCode.APP_ATTEST_INVALID,
            message: 'This registered device already has a different App Attest key',
          });
        }
      }
    }

    const storedDevice = await this.prisma.registeredDevice.findUnique({
      where: { userId_deviceId: { userId, deviceId: dto.deviceId } },
      select: { appAttestCounter: true },
    });
    if (!storedDevice) {
      throw new Error('Registered device disappeared after App Attest registration');
    }
    key.counter = Number(storedDevice.appAttestCounter);

    await Promise.all([
      this.redisService.set(
        appAttestCacheKey(userId, dto.deviceId),
        JSON.stringify(key),
      ),
      this.redisService.set(
        deviceTrustCacheKey(userId, dto.deviceId),
        binding.trustStatus,
        { ttlSec: 2 * 60 * 60 },
      ),
    ]);

    return { keyId: key.keyId, verdict: 'APP_ATTEST_REGISTERED' };
  }

  async consumeAssertionCounter(
    userId: number,
    deviceId: string,
    keyId: string,
    counter: number,
  ): Promise<boolean> {
    const updated = await this.prisma.registeredDevice.updateMany({
      where: {
        userId,
        deviceId,
        isActive: true,
        appAttestKeyId: keyId,
        appAttestCounter: { lt: BigInt(counter) },
      },
      data: { appAttestCounter: BigInt(counter) },
    });
    if (updated.count !== 1) return false;

    const cacheUpdated = await this.redisService.eval(
      CONSUME_APP_ATTEST_COUNTER_SCRIPT,
      [appAttestCacheKey(userId, deviceId)],
      [keyId, String(counter)],
    );
    return Number(cacheUpdated) === 1;
  }
}
