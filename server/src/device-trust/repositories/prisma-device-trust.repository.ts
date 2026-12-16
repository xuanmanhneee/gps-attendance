import { Injectable } from '@nestjs/common';
import {
  AuditEntityType,
  AuditAction,
  type Device,
  type DeviceRequest,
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
const activeDevice = {
  resetAt: null,
  candidate: false,
  replacements: { none: { status: 'PENDING' } },
  requests: { none: { status: 'PENDING' } },
} as const;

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
  // điều kiện đăng ký nếu PostgreSQL phát hiện xung đột ghi hoặc phantom.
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

  async recordSuccess(id: number, sessionId: number) {
    // Chỉ giữ ba phiên khác nhau, cập nhật nguyên tử khi nhiều phiên kết thúc cùng lúc.
    await this.prisma.$executeRaw`
      UPDATE registered_devices SET successful_sessions=array_append(successful_sessions,${sessionId}::integer),
      approved=cardinality(successful_sessions)>=2,
      trust_status=CASE WHEN cardinality(successful_sessions)>=2 THEN 'TRUSTED'::"DeviceTrustStatus" ELSE trust_status END
      WHERE id=${id} AND reset_at IS NULL AND trust_status <> 'BLOCKED' AND NOT approved
      AND NOT (${sessionId}::integer=ANY(successful_sessions)) AND cardinality(successful_sessions)<3`;
  }

  trustedDevices(userIds: number[]) {
    return this.prisma.registeredDevice.findMany({
      where: {
        userId: { in: userIds },
        trustStatus: 'TRUSTED',
        approved: true,
        ...activeDevice,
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
        ...activeDevice,
      },
      data: { platform, model, lastSeenAt: new Date() },
      select: { id: true, trustStatus: true, approved: true, blockedAt: true },
    });
    if (matched)
      return {
        ...matched,
        eligible:
          matched.blockedAt === null &&
          matched.trustStatus === 'TRUSTED' &&
          matched.approved,
      };

    return this.serialize(async (tx) => {
      const devices = tx.registeredDevice;
      const { fingerprint } = key;
      const existing = await devices.findFirst({
        where: { fingerprint, resetAt: null, candidate: false },
      });
      if (existing) {
        if (
          existing.publicKey !== key.publicKey ||
          existing.deviceId !== deviceId
        )
          return null;
        if (existing.userId !== userId)
          return {
            id: null,
            ownedByOther: true,
            trustStatus:
              existing.trustStatus === 'BLOCKED'
                ? ('BLOCKED' as const)
                : ('UNVERIFIED' as const),
            approved: false,
          };
        // Máy đang chờ đổi vẫn được điểm danh theo quy tắc thường.
        const updated = await devices.update({
          where: { id: existing.id },
          data: { platform, model, lastSeenAt: new Date() },
          select: { id: true, trustStatus: true, approved: true },
        });
        return { ...updated, eligible: false };
      }

      const blocked = await devices.findFirst({
        where: { userId, deviceId, trustStatus: 'BLOCKED', resetAt: null },
        select: { id: true },
      });
      if (blocked)
        return {
          id: blocked.id,
          trustStatus: 'BLOCKED' as const,
          approved: false,
        };
      if (
        await devices.findFirst({
          where: {
            userId,
            resetAt: null,
            OR: [{ candidate: false }, { fingerprint }],
          },
          select: { id: true },
        })
      )
        return {
          id: null,
          ownedByOther: false,
          trustStatus: 'UNVERIFIED' as const,
          approved: false,
        };
      const created = await devices.create({
        data: {
          userId,
          deviceId,
          platform,
          model,
          ...key,
          trustStatus: 'UNVERIFIED',
        },
        select: { id: true, trustStatus: true, approved: true },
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
      return created;
    });
  }

  async requests(
    userId?: number,
  ): Promise<Omit<DeviceRequest, 'fastCheckInSuspended'>[]> {
    const select = { id: true, model: true, platform: true, fingerprint: true };
    const rows = await this.prisma.deviceRequest.findMany({
      where: userId === undefined ? { status: 'PENDING' } : { userId },
      orderBy: { id: userId === undefined ? 'asc' : 'desc' },
      include: {
        target: { select: { ...select, user: include.user } },
        previous: { select },
      },
    });
    return rows.map(
      ({
        id,
        target: { user, ...target },
        previous,
        status,
        reason,
        decisionNote,
        createdAt,
      }) => ({
        id,
        target,
        previous,
        userCode: user.code,
        userFullname: user.fullname,
        reason,
        decisionNote,
        status: status as DeviceRequest['status'],
        createdAt: createdAt.toISOString(),
      }),
    );
  }

  submit(
    userId: number,
    key: VerifiedKey,
    device: Device,
    reason: string,
    previousId?: number,
  ) {
    return this.serialize(async (tx) => {
      const devices = tx.registeredDevice;
      const current = await devices.findFirst({
        where: { userId, resetAt: null, candidate: false },
      });
      if (!current || current.trustStatus === 'BLOCKED' || current.blockedAt)
        return false;
      if (
        await tx.deviceRequest.findFirst({
          where: { userId, status: 'PENDING' },
        })
      )
        return false;
      let target = current;
      if (previousId) {
        if (
          current.id !== previousId ||
          current.fingerprint === key.fingerprint ||
          (await devices.findFirst({
            where: {
              fingerprint: key.fingerprint,
              resetAt: null,
              candidate: false,
            },
          }))
        )
          return false;
        target = await devices.create({
          data: {
            userId,
            deviceId: device.deviceId,
            model: device.model,
            platform: device.platform,
            ...key,
            candidate: true,
          },
        });
      } else if (
        current.approved ||
        current.fingerprint !== key.fingerprint ||
        current.publicKey !== key.publicKey ||
        current.deviceId !== device.deviceId
      )
        return false;
      const request = await tx.deviceRequest.create({
        data: { userId, targetId: target.id, previousId, reason },
      });
      await tx.auditLog.create({
        data: {
          actorId: userId,
          entityType: AuditEntityType.REGISTERED_DEVICE,
          entityId: String(target.id),
          action: AuditAction.DEVICE_REQUEST_SUBMITTED,
          reason,
          metadata: { requestId: request.id, previousId: previousId ?? null },
        },
      });
      return true;
    });
  }

  decide(
    id: number,
    actorId: number,
    status: 'APPROVED' | 'REJECTED' | 'CANCELLED',
    note?: string,
  ) {
    return this.serialize(async (tx) => {
      const request = await tx.deviceRequest.findFirst({
        where: {
          id,
          status: 'PENDING',
          ...(status === 'CANCELLED' && { userId: actorId }),
        },
        include: { target: true, previous: true },
      });
      if (!request) return false;
      const { target, previous, userId } = request;
      const now = new Date();
      if (status === 'APPROVED') {
        if (
          !target.publicKey ||
          !target.fingerprint ||
          target.candidate !== !!previous ||
          previous?.candidate ||
          previous?.id === target.id ||
          (previous &&
            (await tx.registeredDevice.findFirst({
              where: {
                fingerprint: target.fingerprint,
                resetAt: null,
                candidate: false,
              },
            }))) ||
          [target, previous].some(
            (row) =>
              row &&
              (row.userId !== userId ||
                row.resetAt ||
                row.blockedAt ||
                row.trustStatus === 'BLOCKED'),
          )
        )
          return false;
        if (previous)
          await tx.registeredDevice.update({
            where: { id: previous.id },
            data: { trustStatus: 'UNVERIFIED', approved: false, resetAt: now },
          });
        await tx.registeredDevice.update({
          where: { id: target.id },
          data: { trustStatus: 'TRUSTED', approved: true, candidate: false },
        });
      } else if (target.candidate) {
        await tx.registeredDevice.update({
          where: { id: target.id },
          data: { resetAt: now },
        });
      }
      await tx.deviceRequest.update({
        where: { id },
        data: {
          status,
          decisionNote: note,
          resolvedBy: actorId,
          resolvedAt: now,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId,
          entityType: AuditEntityType.REGISTERED_DEVICE,
          entityId: String(target.id),
          action: AuditAction[`DEVICE_REQUEST_${status}`],
          reason: note,
          metadata: { requestId: id, previousId: request.previousId, userId },
        },
      });
      return true;
    });
  }

  async mine(userId: number) {
    const rows = await this.prisma.registeredDevice.findMany({
      where: { userId, resetAt: null, candidate: false },
      orderBy: [{ lastSeenAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        model: true,
        platform: true,
        deviceId: true,
        fingerprint: true,
        trustStatus: true,
        successfulSessions: true,
        approved: true,
      },
    });
    return rows.map(({ successfulSessions, ...row }) => ({
      ...row,
      successCount: successfulSessions.length,
    }));
  }

  async list({ search, trustStatus, page, limit }: ListDevicesDto) {
    const where: Prisma.RegisteredDeviceWhereInput = {
      trustStatus,
      resetAt: null,
      candidate: false,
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
      if (!existing || existing.resetAt || existing.candidate) return null;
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
              candidate: true,
              requests: { some: { previousId: id, status: 'PENDING' } },
              fingerprint: { not: null },
            },
            include,
            take: 2,
          });
          if (matches.length !== 1 || matches[0].trustStatus === 'BLOCKED')
            return 'invalid' as const;
          target = matches[0];
          if (
            !target.publicKey ||
            !target.fingerprint ||
            change.data.trustStatus !== 'TRUSTED' ||
            (await devices.findFirst({
              where: {
                fingerprint: target.fingerprint,
                candidate: false,
                resetAt: null,
              },
            }))
          )
            return 'invalid' as const;
          await reset();
          await tx.deviceRequest.updateMany({
            where: { targetId: target.id, previousId: id, status: 'PENDING' },
            data: {
              status: 'APPROVED',
              resolvedBy: actorId,
              resolvedAt: new Date(),
              decisionNote: change.data.note,
            },
          });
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
        }
        after = toItem(
          await devices.update({
            where: { id: target.id },
            include,
            data: {
              trustStatus,
              ...(target.candidate && { candidate: false, approved: true }),
              ...(trustStatus !== 'TRUSTED' && {
                approved: false,
                successfulSessions: [],
              }),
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
