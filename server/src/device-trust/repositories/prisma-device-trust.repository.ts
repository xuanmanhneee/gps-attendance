import { Injectable } from '@nestjs/common';
import {
  AuditEntityType,
  type Device,
  type RegisteredDeviceItem,
} from '@gps-attendance/shared';
import type { Prisma } from '../../prisma/generated/client';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  DeviceChange,
  IDeviceTrustRepository,
} from '../device-trust.repository';
import type { ListDevicesDto } from '../dto/device-trust.dto';

const include = { user: { select: { code: true, fullname: true } } } as const;

function toItem(
  row: Prisma.RegisteredDeviceGetPayload<{ include: typeof include }>,
): RegisteredDeviceItem {
  return {
    id: row.id,
    userId: row.userId,
    userCode: row.user.code,
    userFullname: row.user.fullname,
    deviceId: row.deviceId,
    platform: row.platform,
    model: row.model,
    trustStatus: row.trustStatus,
    firstSeenAt: row.firstSeenAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
    blockedAt: row.blockedAt?.toISOString() ?? null,
  };
}

@Injectable()
export class PrismaDeviceTrustRepository implements IDeviceTrustRepository {
  constructor(private readonly prisma: PrismaService) {}

  async register(userId: number, { deviceId, platform, model }: Device) {
    const { trustStatus } = await this.prisma.registeredDevice.upsert({
      where: { userId_deviceId: { userId, deviceId } },
      create: { userId, deviceId, platform, model },
      update: { platform, model, lastSeenAt: new Date() },
      select: { trustStatus: true },
    });
    return trustStatus;
  }

  async list({ search, trustStatus, page, limit }: ListDevicesDto) {
    const where: Prisma.RegisteredDeviceWhereInput = { trustStatus };
    if (search?.trim()) {
      const filter = { contains: search.trim(), mode: 'insensitive' as const };
      where.OR = [
        { deviceId: filter },
        { model: filter },
        { user: { code: filter } },
        { user: { fullname: filter } },
      ];
    }
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.registeredDevice.count({ where }),
      this.prisma.registeredDevice.findMany({
        where,
        include,
        orderBy: [{ lastSeenAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      items: rows.map(toItem),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  change(id: number, actorId: number, change: DeviceChange) {
    return this.prisma.$transaction(async (tx) => {
      const devices = tx.registeredDevice;
      const existing = await devices.findUnique({ where: { id }, include });
      if (!existing) return null;
      const before = toItem(existing);
      let after: RegisteredDeviceItem | undefined;
      let merged: RegisteredDeviceItem | undefined;

      if (change.action === 'DEVICE_RESET') {
        await devices.delete({ where: { id } });
      } else {
        const { trustStatus } = change.data;
        const data: Prisma.RegisteredDeviceUpdateInput = {
          trustStatus,
          blockedAt: trustStatus === 'BLOCKED' ? new Date() : null,
        };
        if (change.action === 'DEVICE_REPLACED') {
          const { newDeviceId, newPlatform, newModel } = change.data;
          const deviceId = newDeviceId?.trim();
          if (deviceId && deviceId !== existing.deviceId) {
            // Máy mới có thể đã được đăng ký qua lần điểm danh chờ duyệt.
            const other = await devices.findUnique({
              where: { userId_deviceId: { userId: existing.userId, deviceId } },
              include,
            });
            if (other) {
              merged = toItem(other);
              await devices.delete({ where: { id: other.id } });
            }
            data.deviceId = deviceId;
          }
          data.platform = newPlatform ?? merged?.platform;
          data.model = newModel?.trim() || merged?.model;
          data.lastSeenAt = new Date();
        }
        after = toItem(await devices.update({ where: { id }, data, include }));
      }

      await tx.auditLog.create({
        data: {
          actorId,
          entityType: AuditEntityType.REGISTERED_DEVICE,
          entityId: String(id),
          action: change.action,
          reason: change.data.note,
          oldValue: { ...before },
          newValue: after && { ...after },
          metadata: merged && { merged: { ...merged } },
        },
      });
      return after ?? before;
    });
  }
}
