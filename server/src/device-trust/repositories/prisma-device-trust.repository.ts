import { Injectable } from '@nestjs/common';
import {
  RiskPoints,
  AuditEntityType,
  AuditAction,
  type Device,
  type RegisteredDeviceItem,
} from '@gps-attendance/shared';
import type { Prisma } from '../../prisma/generated/client';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  DeviceChange,
  VerifiedKey,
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
    fingerprint: row.fingerprint,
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

  // Các đăng ký đồng thời có thể trùng user, mã máy hoặc khóa. Đọc lại toàn bộ
  // điều kiện TOFU nếu PostgreSQL phát hiện xung đột ghi hoặc phantom.
  private async serialize<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.prisma.$transaction(work, {
          isolationLevel: 'Serializable',
        });
      } catch (error) {
        // adapter-pg trả SQLSTATE trực tiếp nếu xung đột xảy ra ở COMMIT.
        const { code, cause } = error as {
          code?: string;
          cause?: { originalCode?: string };
        };
        const conflict =
          code === 'P2034' ||
          code === 'P2002' ||
          cause?.originalCode === '40001';
        if (attempt >= 3 || !conflict) throw error;
      }
    }
  }

  trustedDevices(userIds: number[]) {
    return this.prisma.registeredDevice.findMany({
      where: {
        userId: { in: userIds },
        trustStatus: 'TRUSTED',
        resetAt: null,
        blockedAt: null,
      },
      select: {
        id: true,
        userId: true,
        deviceId: true,
        fingerprint: true,
        publicKey: true,
      },
    });
  }

  async recordSeen(rows: { id: number; fingerprint: string; seen: number }[]) {
    await this.prisma.$executeRaw`
      UPDATE registered_devices d SET last_seen_at=GREATEST(d.last_seen_at,to_timestamp(r.seen/1000.0) AT TIME ZONE 'UTC')
      FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r(id integer, fingerprint text, seen bigint)
      WHERE d.id=r.id AND d.fingerprint=r.fingerprint AND d.reset_at IS NULL AND d.trust_status='TRUSTED'`;
  }

  async register(
    userId: number,
    { deviceId, platform, model }: Device,
    key: VerifiedKey,
  ) {
    // Chỉ cần Serializable khi phải xét lịch sử đăng ký. Máy đã liên kết
    // được kiểm tra và cập nhật trong cùng một lệnh, kể cả khi vừa bị chặn.
    const [matched] = await this.prisma.registeredDevice.updateManyAndReturn({
      where: {
        userId,
        deviceId,
        fingerprint: key.fingerprint,
        publicKey: key.publicKey,
        resetAt: null,
      },
      data: { platform, model, lastSeenAt: new Date() },
      select: { id: true, trustStatus: true },
    });
    if (matched) return matched;

    return this.serialize(async (tx) => {
      const devices = tx.registeredDevice;
      const { fingerprint } = key;
      const existing = await devices.findFirst({
        where: { userId, fingerprint, resetAt: null },
      });
      if (existing) {
        if (
          existing.publicKey !== key.publicKey ||
          existing.deviceId !== deviceId
        )
          return null;
        return devices.update({
          where: { id: existing.id },
          data: { platform, model, lastSeenAt: new Date() },
          select: { id: true, trustStatus: true },
        });
      }

      const prior = await devices.findFirst({
        where: { OR: [{ userId }, { fingerprint }, { deviceId }] },
        select: { id: true },
      });
      const blocked =
        prior &&
        (await devices.findFirst({
          where: { userId, deviceId, trustStatus: 'BLOCKED', resetAt: null },
          select: { id: true },
        }));
      if (blocked) return { id: blocked.id, trustStatus: 'BLOCKED' as const };
      const created = await devices.create({
        data: {
          userId,
          deviceId,
          platform,
          model,
          ...key,
          trustStatus: prior ? 'UNVERIFIED' : 'TRUSTED',
        },
        select: { id: true, trustStatus: true },
      });
      await tx.auditLog.create({
        data: {
          entityType: AuditEntityType.REGISTERED_DEVICE,
          entityId: String(created.id),
          actorId: userId,
          action: AuditAction.DEVICE_REGISTERED,
          metadata: { device: fingerprint.slice(0, 16) },
        },
      });
      if (!prior)
        await tx.auditLog.create({
          data: {
            entityType: AuditEntityType.REGISTERED_DEVICE,
            entityId: String(created.id),
            actorId: userId,
            action: AuditAction.DEVICE_FIRST_USE_TRUSTED,
            metadata: { fingerprint },
          },
        });
      return created;
    });
  }

  async linkedUsers(userId: number, fingerprint: string) {
    const links = await this.prisma.registeredDevice.findMany({
      where: {
        fingerprint,
        trustStatus: 'TRUSTED',
        resetAt: null,
        userId: { not: userId },
      },
      select: { userId: true },
      distinct: ['userId'],
    });
    return links.map((link) => link.userId);
  }

  warnSharedLogin(
    userId: number,
    fingerprint: string,
    sessionIds: number[],
    linked: Map<number, number[]>,
  ) {
    return this.serialize(async (tx) => {
      const now = new Date();
      // Trạng thái mở được suy ra theo thời gian. Redis có cả phiên chuẩn bị mở và phiên chờ chốt.
      const open = await tx.attendanceSession.findMany({
        where: {
          id: { in: sessionIds },
          status: { notIn: ['cancelled', 'closed'] },
          openAt: { lte: now },
          closeAt: { gt: now },
        },
        select: { id: true },
      });
      if (!open.length) return false;
      const device = fingerprint.slice(0, 16);
      const kind = 'DEVICE_SHARED';
      for (const [linkedUserId, common] of linked) {
        const trusted = await tx.registeredDevice.findFirst({
          where: {
            userId: linkedUserId,
            fingerprint,
            trustStatus: 'TRUSTED',
            resetAt: null,
          },
          select: { id: true },
        });
        if (!trusted || linkedUserId === userId) continue;
        for (const { id: sessionId } of open) {
          if (!common.includes(sessionId)) continue;
          const entityId = String(sessionId);
          const previous = await tx.auditLog.findFirst({
            where: {
              entityType: AuditEntityType.ATTENDANCE_SESSION,
              entityId,
              actorId: userId,
              action: AuditAction.DEVICE_SHARED,
              AND: [
                { metadata: { path: ['linkedUserId'], equals: linkedUserId } },
                { metadata: { path: ['device'], equals: device } },
              ],
            },
            select: { id: true },
          });
          if (previous) continue;
          await tx.auditLog.create({
            data: {
              entityType: AuditEntityType.ATTENDANCE_SESSION,
              entityId,
              actorId: userId,
              action: AuditAction.DEVICE_SHARED,
              metadata: {
                member: true,
                device,
                linkedUserId,
                loginUserId: userId,
              },
              riskFlags: {
                createMany: {
                  skipDuplicates: true,
                  data: [linkedUserId, userId].map((id) => ({
                    userId: id,
                    sessionId,
                    kind,
                    device,
                    points: RiskPoints.DEVICE_SHARED,
                  })),
                },
              },
            },
          });
        }
      }
      return !!(await tx.riskFlag.findFirst({
        where: {
          userId,
          device,
          kind,
          sessionId: { in: open.map((s) => s.id) },
          status: { in: ['OPEN', 'CONFIRMED'] },
        },
        select: { id: true },
      }));
    });
  }

  mine(userId: number) {
    return this.prisma.registeredDevice.findMany({
      where: { userId, resetAt: null },
      orderBy: [{ lastSeenAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        model: true,
        platform: true,
        deviceId: true,
        fingerprint: true,
        trustStatus: true,
      },
    });
  }

  async list({ search, trustStatus, page, limit }: ListDevicesDto) {
    const where: Prisma.RegisteredDeviceWhereInput = {
      trustStatus,
      resetAt: null,
    };
    if (search?.trim()) {
      const filter = { contains: search.trim(), mode: 'insensitive' as const };
      where.OR = [
        { deviceId: filter },
        { model: filter },
        { fingerprint: filter },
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
    return this.serialize(async (tx) => {
      const devices = tx.registeredDevice;
      const existing = await devices.findUnique({ where: { id }, include });
      if (!existing || existing.resetAt) return null;
      const before = toItem(existing);
      const userId = existing.userId;
      let target = existing;
      let after: RegisteredDeviceItem | undefined;
      const reset = async () => {
        await devices.update({
          where: { id },
          data: { resetAt: new Date(), trustStatus: 'UNVERIFIED' },
        });
      };
      if (change.action === 'DEVICE_RESET') {
        if (existing.trustStatus === 'BLOCKED') return 'invalid' as const;
        await reset();
      } else {
        if (change.action === 'DEVICE_REPLACED') {
          // Chỉ chuyển quyền sang khóa đã đăng ký, không gán khóa cũ cho ID mới.
          const deviceId = change.data.newDeviceId?.trim();
          if (!deviceId || existing.trustStatus === 'BLOCKED')
            return 'invalid' as const;
          const matches = await devices.findMany({
            where: {
              userId,
              deviceId,
              id: { not: id },
              resetAt: null,
              fingerprint: { not: null },
            },
            include,
            take: 2,
          });
          if (matches.length !== 1 || matches[0].trustStatus === 'BLOCKED')
            return 'invalid' as const;
          target = matches[0];
          await reset();
        }
        if (
          change.review &&
          (change.review.userId !== userId ||
            change.review.fingerprint !== target.fingerprint ||
            target.trustStatus !== 'UNVERIFIED')
        ) {
          return 'invalid' as const;
        }
        const { trustStatus } = change.data;
        if (trustStatus === 'TRUSTED') {
          if (!target.fingerprint || !target.publicKey)
            return 'invalid' as const;
          const previous = await devices.findFirst({
            where: {
              userId,
              trustStatus: 'TRUSTED',
              resetAt: null,
              id: { not: target.id },
            },
          });
          if (previous) {
            await devices.update({
              where: { id: previous.id },
              data: { trustStatus: 'UNVERIFIED' },
            });
            await tx.auditLog.create({
              data: {
                actorId,
                entityType: AuditEntityType.REGISTERED_DEVICE,
                entityId: String(previous.id),
                action: AuditAction.DEVICE_TRUST_UPDATED,
                metadata: { replacedBy: target.id },
                oldValue: { trustStatus: 'TRUSTED' },
                newValue: { trustStatus: 'UNVERIFIED' },
              },
            });
          }
        }
        after = toItem(
          await devices.update({
            where: { id: target.id },
            include,
            data: {
              trustStatus,
              blockedAt: trustStatus === 'BLOCKED' ? new Date() : null,
            },
          }),
        );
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
          metadata: change.review && { ...change.review },
        },
      });
      return after ?? before;
    });
  }
}
