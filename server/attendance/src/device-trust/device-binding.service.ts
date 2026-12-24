import { Injectable, Optional } from '@nestjs/common';
import { DeviceTrustStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../common/database/prisma.service';
import { RedisService } from '../redis/redis.service';
import { RedisCacheService } from '../redis/redis-cache.service';
import {
  DEVICE_TRUST_CACHE_TTL_SECONDS,
  deviceBindingCacheKey,
  deviceTrustCacheKey,
} from './device-trust-cache';

export type DeviceBindingConflictReason =
  'DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT' | 'ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN';

export type DeviceBindingResult =
  | {
      allowed: true;
      trustStatus: DeviceTrustStatus;
      databaseRead?: boolean;
    }
  | {
      allowed: false;
      reason: DeviceBindingConflictReason;
      databaseRead?: boolean;
    };

@Injectable()
export class DeviceBindingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    @Optional() private readonly redisCacheService?: RedisCacheService,
  ) {}

  private get cacheStore(): RedisCacheService | RedisService {
    return this.redisCacheService ?? this.redisService;
  }

  async ensureBinding(input: {
    userId: number;
    deviceId: string;
    platform: string;
    model: string;
    cachedBindingDeviceId?: string | null;
    cachedTrustStatus?: string | null;
  }): Promise<DeviceBindingResult> {
    if (input.cachedBindingDeviceId && input.cachedBindingDeviceId !== 'NONE') {
      if (input.cachedBindingDeviceId !== input.deviceId) {
        return {
          allowed: false,
          reason: 'ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN',
          databaseRead: false,
        };
      }
      if (
        input.cachedTrustStatus === DeviceTrustStatus.TRUSTED ||
        input.cachedTrustStatus === DeviceTrustStatus.UNVERIFIED ||
        input.cachedTrustStatus === DeviceTrustStatus.BLOCKED
      ) {
        return {
          allowed: true,
          trustStatus: input.cachedTrustStatus,
          databaseRead: false,
        };
      }
    }

    let result: DeviceBindingResult;
    try {
      result = await this.prisma.$transaction(async (transaction) => {
        const [deviceOwner, userDevice] = await Promise.all([
          transaction.registeredDevice.findFirst({
            where: { deviceId: input.deviceId, isActive: true },
          }),
          transaction.registeredDevice.findFirst({
            where: { userId: input.userId, isActive: true },
          }),
        ]);

        if (deviceOwner && deviceOwner.userId !== input.userId) {
          return {
            allowed: false,
            reason: 'DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT',
          };
        }
        if (userDevice && userDevice.deviceId !== input.deviceId) {
          return {
            allowed: false,
            reason: 'ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN',
          };
        }

        const currentDevice = deviceOwner ?? userDevice;
        if (currentDevice) {
          const updated = await transaction.registeredDevice.update({
            where: { id: currentDevice.id },
            data: {
              platform: input.platform,
              model: input.model,
              lastSeenAt: new Date(),
            },
            select: { trustStatus: true },
          });
          return { allowed: true, trustStatus: updated.trustStatus };
        }

        const pendingRequest =
          await transaction.deviceBindingRequest.findUnique({
            where: { pendingUserId: input.userId },
            select: { id: true },
          });
        if (pendingRequest) {
          return {
            allowed: false,
            reason: 'ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN',
          };
        }

        const historicalDevice = await transaction.registeredDevice.findUnique({
          where: {
            userId_deviceId: {
              userId: input.userId,
              deviceId: input.deviceId,
            },
          },
        });
        const boundDevice = historicalDevice
          ? await transaction.registeredDevice.update({
              where: { id: historicalDevice.id },
              data: {
                isActive: true,
                trustStatus: DeviceTrustStatus.UNVERIFIED,
                trustedPermanentlyAt: null,
                blockedAt: null,
                platform: input.platform,
                model: input.model,
                lastSeenAt: new Date(),
              },
              select: { trustStatus: true },
            })
          : await transaction.registeredDevice.create({
              data: {
                userId: input.userId,
                deviceId: input.deviceId,
                platform: input.platform,
                model: input.model,
                trustStatus: DeviceTrustStatus.UNVERIFIED,
                isActive: true,
              },
              select: { trustStatus: true },
            });

        return { allowed: true, trustStatus: boundDevice.trustStatus };
      });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      ) {
        throw error;
      }

      const concurrentResult = await this.readBindingResult(input);
      if (!concurrentResult) throw error;
      result = concurrentResult;
    }

    if (result.allowed) {
      await Promise.all([
        this.cacheStore.set(
          deviceTrustCacheKey(input.userId, input.deviceId),
          result.trustStatus,
          { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
        ),
        this.cacheStore.set(
          deviceBindingCacheKey(input.userId),
          input.deviceId,
          { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
        ),
      ]);
    }
    return { ...result, databaseRead: true };
  }

  private async readBindingResult(input: {
    userId: number;
    deviceId: string;
  }): Promise<DeviceBindingResult | undefined> {
    const [deviceOwner, userDevice] = await Promise.all([
      this.prisma.registeredDevice.findFirst({
        where: { deviceId: input.deviceId, isActive: true },
      }),
      this.prisma.registeredDevice.findFirst({
        where: { userId: input.userId, isActive: true },
      }),
    ]);

    if (deviceOwner && deviceOwner.userId !== input.userId) {
      return {
        allowed: false,
        reason: 'DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT',
      };
    }
    if (userDevice && userDevice.deviceId !== input.deviceId) {
      return {
        allowed: false,
        reason: 'ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN',
      };
    }
    if (deviceOwner || userDevice) {
      return {
        allowed: true,
        trustStatus: (deviceOwner ?? userDevice)!.trustStatus,
      };
    }
  }
}
