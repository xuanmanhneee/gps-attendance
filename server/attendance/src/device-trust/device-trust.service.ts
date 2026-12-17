import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DeviceTrustStatus, Prisma } from '@prisma/client';
import { DeviceTrustErrorCode } from '@gps-attendance/shared';
import { PrismaService } from '../common/database/prisma.service';
import { UpdateDeviceTrustDto } from './dto/update-device-trust.dto';
import { ReplaceDeviceDto } from './dto/replace-device.dto';
import { RedisService } from '../redis/redis.service';
import {
  DEVICE_TRUST_CACHE_TTL_SECONDS,
  deviceBindingCacheKey,
  deviceTrustCacheKey,
} from './device-trust-cache';

@Injectable()
export class DeviceTrustService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
  ) {}

  async listDevices(options: {
    search?: string;
    trustStatus?: DeviceTrustStatus;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(100, Math.max(1, options.limit ?? 50));
    const skip = (page - 1) * limit;

    const where: Prisma.RegisteredDeviceWhereInput = {};

    if (options.trustStatus) {
      where.trustStatus = options.trustStatus;
    }

    if (options.search && options.search.trim()) {
      const q = options.search.trim();
      where.OR = [
        { deviceId: { contains: q, mode: 'insensitive' } },
        { model: { contains: q, mode: 'insensitive' } },
        { user: { code: { contains: q, mode: 'insensitive' } } },
        { user: { fullname: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.registeredDevice.count({ where }),
      this.prisma.registeredDevice.findMany({
        where,
        include: {
          user: {
            select: { id: true, code: true, fullname: true, email: true },
          },
        },
        orderBy: { lastSeenAt: 'desc' },
        skip,
        take: limit,
      }),
    ]);

    return {
      items: items.map((item) => ({
        id: item.id,
        userId: item.userId,
        userCode: item.user.code,
        userFullname: item.user.fullname,
        userEmail: item.user.email,
        deviceId: item.deviceId,
        isActive: item.isActive,
        platform: item.platform,
        model: item.model,
        trustStatus: item.trustStatus,
        firstSeenAt: item.firstSeenAt.toISOString(),
        lastSeenAt: item.lastSeenAt.toISOString(),
        blockedAt: item.blockedAt?.toISOString() ?? null,
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getMyDevice(userId: number) {
    const device = await this.prisma.registeredDevice.findFirst({
      where: { userId, isActive: true },
      orderBy: { lastSeenAt: 'desc' },
      select: {
        deviceId: true,
        platform: true,
        model: true,
        trustStatus: true,
        firstSeenAt: true,
        lastSeenAt: true,
      },
    });

    return device
      ? {
          ...device,
          firstSeenAt: device.firstSeenAt.toISOString(),
          lastSeenAt: device.lastSeenAt.toISOString(),
        }
      : null;
  }

  async updateTrust(deviceId: number, actorUserId: number, dto: UpdateDeviceTrustDto) {
    const existing = await this.prisma.registeredDevice.findUnique({
      where: { id: deviceId },
      include: { user: { select: { code: true, fullname: true } } },
    });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy thiết bị đã đăng ký');
    }
    if (!existing.isActive) {
      throw new ConflictException({
        code: DeviceTrustErrorCode.ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN,
        message: 'Thiết bị này không còn được gắn với tài khoản',
      });
    }

    await this.redisService.del(
      deviceTrustCacheKey(existing.userId, existing.deviceId),
    );
    const result = await this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.registeredDevice.update({
        where: { id: deviceId },
        data: {
          trustStatus: dto.trustStatus,
          blockedAt: dto.trustStatus === DeviceTrustStatus.BLOCKED ? new Date() : null,
        },
      });
      await transaction.auditLog.create({
        data: {
          actorUserId,
          action: 'DEVICE_TRUST_UPDATED',
          entityType: 'RegisteredDevice',
          entityId: String(deviceId),
          metadata: {
            userCode: existing.user.code,
            deviceId: existing.deviceId,
            before: existing.trustStatus,
            after: updated.trustStatus,
            note: dto.note ?? null,
          },
        },
      });

      return {
        id: updated.id,
        userCode: existing.user.code,
        userFullname: existing.user.fullname,
        deviceId: updated.deviceId,
        platform: updated.platform,
        model: updated.model,
        trustStatus: updated.trustStatus,
        blockedAt: updated.blockedAt?.toISOString() ?? null,
      };
    });
    await this.redisService.set(
      deviceTrustCacheKey(existing.userId, existing.deviceId),
      result.trustStatus,
      { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
    );
    return result;
  }

  /**
   * Cập nhật / thay thế thiết bị khi sinh viên đổi điện thoại mới
   */
  async replaceDevice(deviceId: number, actorUserId: number, dto: ReplaceDeviceDto) {
    const existing = await this.prisma.registeredDevice.findUnique({
      where: { id: deviceId },
      include: { user: { select: { id: true, code: true, fullname: true } } },
    });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy thiết bị để cập nhật');
    }
    if (!existing.isActive) {
      throw new ConflictException({
        code: DeviceTrustErrorCode.ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN,
        message: 'Chỉ có thể thay thế thiết bị đang được gắn với tài khoản',
      });
    }

    const newDeviceId = dto.newDeviceId?.trim() || existing.deviceId;
    const newTrustStatus =
      dto.trustStatus ??
      (newDeviceId === existing.deviceId
        ? existing.trustStatus
        : DeviceTrustStatus.UNVERIFIED);
    const newModel = dto.newModel?.trim() || existing.model;
    const newPlatform = dto.newPlatform?.trim() || existing.platform;

    if (newDeviceId !== existing.deviceId) {
      await this.redisService.del(deviceBindingCacheKey(existing.userId));
    } else {
      await this.redisService.del(
        deviceTrustCacheKey(existing.userId, existing.deviceId),
      );
    }
    const result = await this.prisma.$transaction(async (transaction) => {
      let updated;
      if (newDeviceId !== existing.deviceId) {
        const owner = await transaction.registeredDevice.findFirst({
          where: { deviceId: newDeviceId, isActive: true },
        });
        if (owner && owner.id !== deviceId) {
          throw new ConflictException({
            code: DeviceTrustErrorCode.DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT,
            message: 'Thiết bị mới đang được gắn với một tài khoản khác',
          });
        }

        const now = new Date();
        await transaction.registeredDevice.update({
          where: { id: deviceId },
          data: {
            isActive: false,
            trustStatus: DeviceTrustStatus.BLOCKED,
            blockedAt: now,
          },
        });

        const historical = await transaction.registeredDevice.findUnique({
          where: {
            userId_deviceId: {
              userId: existing.userId,
              deviceId: newDeviceId,
            },
          },
        });
        updated = historical
          ? await transaction.registeredDevice.update({
              where: { id: historical.id },
              data: {
                isActive: true,
                deviceId: newDeviceId,
                model: newModel,
                platform: newPlatform,
                trustStatus: newTrustStatus,
                blockedAt:
                  newTrustStatus === DeviceTrustStatus.BLOCKED ? now : null,
                lastSeenAt: now,
              },
            })
          : await transaction.registeredDevice.create({
              data: {
                userId: existing.userId,
                deviceId: newDeviceId,
                model: newModel,
                platform: newPlatform,
                trustStatus: newTrustStatus,
                blockedAt:
                  newTrustStatus === DeviceTrustStatus.BLOCKED ? now : null,
                lastSeenAt: now,
                isActive: true,
              },
            });
      } else {
        updated = await transaction.registeredDevice.update({
          where: { id: deviceId },
          data: {
            model: newModel,
            platform: newPlatform,
            trustStatus: newTrustStatus,
            blockedAt:
              newTrustStatus === DeviceTrustStatus.BLOCKED ? new Date() : null,
            lastSeenAt: new Date(),
          },
        });
      }

      await transaction.auditLog.create({
        data: {
          actorUserId,
          action: 'DEVICE_REPLACED_FOR_STUDENT',
          entityType: 'RegisteredDevice',
          entityId: String(deviceId),
          metadata: {
            userCode: existing.user.code,
            oldDeviceId: existing.deviceId,
            oldModel: existing.model,
            newDeviceId: updated.deviceId,
            newModel: updated.model,
            trustStatus: updated.trustStatus,
            note: dto.note ?? 'Đổi điện thoại cho sinh viên',
          },
        },
      });

      return {
        id: updated.id,
        userCode: existing.user.code,
        userFullname: existing.user.fullname,
        deviceId: updated.deviceId,
        isActive: updated.isActive,
        platform: updated.platform,
        model: updated.model,
        trustStatus: updated.trustStatus,
        blockedAt: updated.blockedAt?.toISOString() ?? null,
      };
    }).catch((error: unknown) => {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException({
          code: DeviceTrustErrorCode.DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT,
          message: 'Thiết bị mới đang được gắn với một tài khoản khác',
        });
      }
      throw error;
    });
    if (newDeviceId !== existing.deviceId) {
      await Promise.all([
        this.redisService.set(
          deviceTrustCacheKey(existing.userId, existing.deviceId),
          DeviceTrustStatus.BLOCKED,
          { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
        ),
        this.redisService.set(
          deviceBindingCacheKey(existing.userId),
          newDeviceId,
          { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
        ),
      ]);
    }
    await this.redisService.set(
      deviceTrustCacheKey(existing.userId, newDeviceId),
      result.trustStatus,
      { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
    );
    return result;
  }

  /**
   * Đặt lại (reset/xóa) thiết bị để sinh viên tự do liên kết điện thoại mới trong lần điểm danh tới
   */
  async resetDevice(deviceId: number, actorUserId: number, note?: string) {
    const existing = await this.prisma.registeredDevice.findUnique({
      where: { id: deviceId },
      include: { user: { select: { code: true, fullname: true } } },
    });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy thiết bị cần đặt lại');
    }
    if (!existing.isActive) {
      throw new ConflictException({
        code: DeviceTrustErrorCode.ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN,
        message: 'Thiết bị này đã được gỡ khỏi tài khoản',
      });
    }

    await this.redisService.del(deviceBindingCacheKey(existing.userId));
    await this.redisService.del(
      deviceTrustCacheKey(existing.userId, existing.deviceId),
    );
    const result = await this.prisma.$transaction(async (transaction) => {
      await transaction.registeredDevice.update({
        where: { id: deviceId },
        data: {
          isActive: false,
          trustStatus: DeviceTrustStatus.BLOCKED,
          blockedAt: new Date(),
        },
      });

      await transaction.auditLog.create({
        data: {
          actorUserId,
          action: 'DEVICE_RESET_ALLOWED_CHANGE',
          entityType: 'RegisteredDevice',
          entityId: String(deviceId),
          metadata: {
            userCode: existing.user.code,
            userFullname: existing.user.fullname,
            oldDeviceId: existing.deviceId,
            oldModel: existing.model,
            note: note ?? 'Đặt lại thiết bị cho phép sinh viên liên kết máy mới',
          },
        },
      });

      return {
        message: 'Đã gỡ thiết bị khỏi tài khoản. Sinh viên có thể liên kết điện thoại mới trong lần điểm danh tới.',
        userCode: existing.user.code,
        userFullname: existing.user.fullname,
      };
    });
    await Promise.all([
      this.redisService.set(
        deviceTrustCacheKey(existing.userId, existing.deviceId),
        DeviceTrustStatus.BLOCKED,
        { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
      ),
      this.redisService.set(
        deviceBindingCacheKey(existing.userId),
        'NONE',
        { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
      ),
    ]);
    return result;
  }
}
