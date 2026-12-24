import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { DeviceTrustStatus, Prisma } from '@prisma/client';
import { DeviceTrustErrorCode } from '@gps-attendance/shared';
import { PrismaService } from '../common/database/prisma.service';
import { UpdateDeviceTrustDto } from './dto/update-device-trust.dto';
import { ReplaceDeviceDto } from './dto/replace-device.dto';
import { RedisService } from '../redis/redis.service';
import { RedisCacheService } from '../redis/redis-cache.service';
import { ScopeService } from '../course-scope/scope.service';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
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
    @Optional() private readonly scopeService?: ScopeService,
    @Optional() private readonly redisCacheService?: RedisCacheService,
  ) {}

  private get cacheStore(): RedisCacheService | RedisService {
    return this.redisCacheService ?? this.redisService;
  }

  async listClasses() {
    const users = await this.prisma.user.findMany({
      where: {
        role: 'participant',
        cohort: { not: null },
      },
      select: { cohort: true },
      distinct: ['cohort'],
      orderBy: { cohort: 'asc' },
    });
    return users
      .map(({ cohort }) => cohort)
      .filter((value): value is string => Boolean(value?.trim()))
      .filter(
        (value, index, values) =>
          values.findIndex(
            (candidate) => candidate.toLowerCase() === value.toLowerCase(),
          ) === index,
      );
  }

  async listDevicesForSection(sectionId: number, user: AuthenticatedUser) {
    const scopeService = this.requireScopeService();
    await scopeService.assertCanManageSection(user, sectionId);
    const section = await this.prisma.courseSection.findUnique({
      where: { id: sectionId },
      select: {
        id: true,
        code: true,
        allowOrganizerDeviceTrust: true,
        term: {
          select: {
            name: true,
            academicYear: true,
            semester: true,
            startDate: true,
            endDate: true,
          },
        },
      },
    });
    if (!section) {
      await scopeService.assertCanManageSection(user, sectionId);
      throw new NotFoundException('Course section was not found');
    }

    const enrollments = await this.prisma.classEnrollment.findMany({
      where: { courseSectionId: sectionId, status: 'active' },
      orderBy: { user: { code: 'asc' } },
      select: {
        user: {
          select: {
            id: true,
            code: true,
            fullname: true,
            email: true,
            registeredDevices: {
              where: { isActive: true },
              orderBy: { lastSeenAt: 'desc' },
              select: {
                id: true,
                deviceId: true,
                platform: true,
                model: true,
                isActive: true,
                trustStatus: true,
                trustedPermanentlyAt: true,
                trustedExceptionSessionId: true,
                trustedExceptionExpiresAt: true,
                trustedExceptionReason: true,
                trustedExceptionUsedAt: true,
                firstSeenAt: true,
                lastSeenAt: true,
                blockedAt: true,
              },
            },
            requestedDeviceBindingRequests: {
              orderBy: { requestedAt: 'desc' },
              take: 1,
              select: {
                id: true,
                deviceId: true,
                platform: true,
                model: true,
                reason: true,
                status: true,
                requestedAt: true,
                reviewedAt: true,
                reviewerNote: true,
              },
            },
          },
        },
      },
    });
    const userIds = enrollments.map(({ user }) => user.id);
    const deviceIds = [
      ...new Set(
        enrollments.flatMap(({ user }) => [
          ...user.registeredDevices.map((device) => device.deviceId),
          ...(user.requestedDeviceBindingRequests[0]
            ? [user.requestedDeviceBindingRequests[0].deviceId]
            : []),
        ]),
      ),
    ];
    const endExclusive = new Date(section.term.endDate);
    endExclusive.setDate(endExclusive.getDate() + 1);
    const [activeDeviceOwners, changeLogs] = await Promise.all([
      deviceIds.length
        ? this.prisma.registeredDevice.findMany({
            where: { deviceId: { in: deviceIds }, isActive: true },
            select: { deviceId: true, userId: true },
          })
        : Promise.resolve([] as Array<{ deviceId: string; userId: number }>),
      userIds.length
        ? this.prisma.auditLog.findMany({
            where: {
              action: {
                in: [
                  'DEVICE_RESET_ALLOWED_CHANGE',
                  'DEVICE_REPLACED_FOR_STUDENT',
                  'DEVICE_BINDING_REQUEST_APPROVED',
                ],
              },
              createdAt: {
                gte: section.term.startDate,
                lt: endExclusive,
              },
            },
            select: { action: true, metadata: true },
          })
        : Promise.resolve(
            [] as Array<{ action: string; metadata: Prisma.JsonValue }>,
          ),
    ]);
    const ownersByDeviceId = new Map<string, Set<number>>();
    for (const owner of activeDeviceOwners) {
      const owners = ownersByDeviceId.get(owner.deviceId) ?? new Set<number>();
      owners.add(owner.userId);
      ownersByDeviceId.set(owner.deviceId, owners);
    }
    const duplicateDeviceIds = new Set(
      [...ownersByDeviceId.entries()]
        .filter(([, owners]) => owners.size > 1)
        .map(([deviceId]) => deviceId),
    );
    const usedChangesByUser = new Map<number, number>();
    for (const { action, metadata } of changeLogs) {
      if (
        !metadata ||
        typeof metadata !== 'object' ||
        Array.isArray(metadata)
      ) {
        continue;
      }
      const targetUserId = metadata.targetUserId;
      const isOrganizerChange =
        metadata.actorRole === 'organizer' &&
        typeof targetUserId === 'number' &&
        userIds.includes(targetUserId) &&
        (action === 'DEVICE_RESET_ALLOWED_CHANGE' ||
          action === 'DEVICE_REPLACED_FOR_STUDENT' ||
          (action === 'DEVICE_BINDING_REQUEST_APPROVED' &&
            metadata.isDeviceReplacement === true));
      if (isOrganizerChange) {
        usedChangesByUser.set(
          targetUserId,
          (usedChangesByUser.get(targetUserId) ?? 0) + 1,
        );
      }
    }
    const now = new Date();

    return {
      section: {
        id: section.id,
        code: section.code,
        term: {
          name: section.term.name,
          academicYear: section.term.academicYear,
          semester: section.term.semester,
        },
        allowOrganizerDeviceTrust: section.allowOrganizerDeviceTrust,
      },
      students: enrollments.map(({ user: student }) => ({
        userId: student.id,
        userCode: student.code,
        userFullname: student.fullname,
        userEmail: student.email,
        organizerDeviceChanges: {
          used: usedChangesByUser.get(student.id) ?? 0,
          limit: 2,
        },
        devices: student.registeredDevices.map((device) => ({
          ...device,
          isDuplicateDeviceId: duplicateDeviceIds.has(device.deviceId),
          trustStatus: this.effectiveTrustStatus(device, now),
          trustedPermanentlyAt:
            device.trustedPermanentlyAt?.toISOString() ?? null,
          trustedExceptionExpiresAt:
            device.trustedExceptionExpiresAt?.toISOString() ?? null,
          firstSeenAt: device.firstSeenAt.toISOString(),
          lastSeenAt: device.lastSeenAt.toISOString(),
          blockedAt: device.blockedAt?.toISOString() ?? null,
        })),
        latestBindingRequest: student.requestedDeviceBindingRequests[0]
          ? {
              ...student.requestedDeviceBindingRequests[0],
              isDuplicateDeviceId: activeDeviceOwners.some(
                (owner) =>
                  owner.deviceId ===
                    student.requestedDeviceBindingRequests[0].deviceId &&
                  owner.userId !== student.id,
              ),
              requestedAt:
                student.requestedDeviceBindingRequests[0].requestedAt.toISOString(),
              reviewedAt:
                student.requestedDeviceBindingRequests[0].reviewedAt?.toISOString() ??
                null,
            }
          : null,
      })),
    };
  }

  async countPendingBindingRequestsForOrganizer(organizerId: number) {
    const sections = await this.prisma.courseSection.findMany({
      where: {
        OR: [
          { lecturerId: organizerId },
          { lecturers: { some: { userId: organizerId } } },
        ],
        allowOrganizerDeviceTrust: true,
      },
      select: { id: true },
    });
    const sectionIds = sections.map(({ id }) => id);
    if (sectionIds.length === 0) {
      return { pendingCount: 0 };
    }

    const enrollments = await this.prisma.classEnrollment.findMany({
      where: {
        courseSectionId: { in: sectionIds },
        status: 'active',
      },
      select: { userId: true },
      distinct: ['userId'],
    });
    const userIds = enrollments.map(({ userId }) => userId);
    if (userIds.length === 0) {
      return { pendingCount: 0 };
    }

    const pendingCount = await this.prisma.deviceBindingRequest.count({
      where: {
        userId: { in: userIds },
        status: 'PENDING',
      },
    });
    return { pendingCount };
  }

  private requireScopeService(): ScopeService {
    if (!this.scopeService) {
      throw new Error('Course scope service is not configured');
    }
    return this.scopeService;
  }

  private async authorizeSectionDeviceAction(
    sectionId: number,
    deviceId: number,
    actorUserId: number,
    actorRole: AuthenticatedUser['role'],
  ): Promise<{ userId: number; termId: number }> {
    const scopeService = this.requireScopeService();
    const user: AuthenticatedUser = {
      userId: actorUserId,
      username: '',
      role: actorRole,
    };
    const section = await scopeService.assertCanManageSectionDeviceTrust(
      user,
      sectionId,
    );
    const device = await scopeService.assertDeviceInSection(
      sectionId,
      deviceId,
    );
    return { userId: device.userId, termId: section.termId };
  }

  private async assertOrganizerChangeLimit(
    targetUserId: number,
    termId: number,
  ): Promise<void> {
    const term = await this.prisma.academicTerm.findUnique({
      where: { id: termId },
      select: { startDate: true, endDate: true },
    });
    if (!term) {
      throw new NotFoundException('Academic term was not found');
    }
    const endExclusive = new Date(term.endDate);
    endExclusive.setDate(endExclusive.getDate() + 1);
    const logs = await this.prisma.auditLog.findMany({
      where: {
        action: {
          in: ['DEVICE_RESET_ALLOWED_CHANGE', 'DEVICE_REPLACED_FOR_STUDENT'],
        },
        createdAt: { gte: term.startDate, lt: endExclusive },
      },
      select: { metadata: true },
    });
    const usedChanges = logs.filter(({ metadata }) => {
      if (
        !metadata ||
        typeof metadata !== 'object' ||
        Array.isArray(metadata)
      ) {
        return false;
      }
      return (
        metadata.targetUserId === targetUserId &&
        metadata.actorRole === 'organizer'
      );
    }).length;
    if (usedChanges >= 2) {
      throw new ConflictException({
        code: DeviceTrustErrorCode.SEMESTER_CHANGE_LIMIT_REACHED,
        message:
          'Đã đạt giới hạn 2 lần reset/thay thiết bị cho sinh viên trong học kỳ; vui lòng chuyển Admin xử lý.',
      });
    }
  }

  async listDevices(options: {
    search?: string;
    trustStatus?: DeviceTrustStatus;
    page?: number;
    limit?: number;
    className?: string;
    scope?: 'active' | 'history';
    includeHistory?: boolean;
  }) {
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(100, Math.max(1, options.limit ?? 50));
    const skip = (page - 1) * limit;

    const scope = options.scope ?? 'active';
    const where: Prisma.RegisteredDeviceWhereInput = {
      isActive: scope === 'active',
    };
    if (options.includeHistory) {
      delete where.isActive;
    }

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
        { user: { cohort: { contains: q, mode: 'insensitive' } } },
      ];
    }
    if (options.className?.trim()) {
      const className = options.className.trim();
      where.user = {
        cohort: { equals: className, mode: 'insensitive' },
      };
    }

    const [
      total,
      items,
      activeStatsRows,
      allDeviceHistoryRows,
      resetAuditRows,
      classes,
    ] = await Promise.all([
      this.prisma.registeredDevice.count({ where }),
      this.prisma.registeredDevice.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              code: true,
              fullname: true,
              email: true,
              cohort: true,
            },
          },
        },
        orderBy: { lastSeenAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.registeredDevice.findMany({
        where: { isActive: true },
        select: { trustStatus: true },
      }),
      this.prisma.registeredDevice.findMany({
        select: { id: true, userId: true, deviceId: true, trustStatus: true },
      }),
      this.prisma.auditLog.findMany({
        where: { action: 'DEVICE_RESET_ALLOWED_CHANGE' },
        select: { entityId: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.user.findMany({
        where: {
          role: 'participant',
          cohort: { not: null },
        },
        select: { cohort: true },
        distinct: ['cohort'],
        orderBy: { cohort: 'asc' },
      }),
    ]);
    const now = new Date();
    const activeStats = {
      activeTotal: activeStatsRows.length,
      trusted: activeStatsRows.filter(
        (item) => item.trustStatus === DeviceTrustStatus.TRUSTED,
      ).length,
      unverified: activeStatsRows.filter(
        (item) => item.trustStatus === DeviceTrustStatus.UNVERIFIED,
      ).length,
      blocked: activeStatsRows.filter(
        (item) => item.trustStatus === DeviceTrustStatus.BLOCKED,
      ).length,
      historyTotal: allDeviceHistoryRows.filter((item) => false).length,
    };
    const historyTotal = await this.prisma.registeredDevice.count({
      where: { isActive: false },
    });
    activeStats.historyTotal = historyTotal;
    const resetDeviceIds = new Set(
      resetAuditRows.map(({ entityId }) => entityId),
    );
    const ownerCounts = new Map<string, Set<number>>();
    for (const row of allDeviceHistoryRows) {
      const owners = ownerCounts.get(row.deviceId) ?? new Set<number>();
      owners.add(row.userId);
      ownerCounts.set(row.deviceId, owners);
    }

    return {
      items: items.map((item) => ({
        id: item.id,
        userId: item.userId,
        userCode: item.user.code,
        userFullname: item.user.fullname,
        userEmail: item.user.email,
        className: item.user.cohort,
        deviceId: item.deviceId,
        isActive: item.isActive,
        platform: item.platform,
        model: item.model,
        trustStatus: this.effectiveTrustStatus(item, now),
        trustedExceptionSessionId: item.trustedExceptionSessionId,
        trustedExceptionExpiresAt:
          item.trustedExceptionExpiresAt?.toISOString() ?? null,
        trustedExceptionReason: item.trustedExceptionReason,
        trustedExceptionUsedAt:
          item.trustedExceptionUsedAt?.toISOString() ?? null,
        firstSeenAt: item.firstSeenAt.toISOString(),
        lastSeenAt: item.lastSeenAt.toISOString(),
        blockedAt: item.blockedAt?.toISOString() ?? null,
        wasUsedByAnotherAccount:
          (ownerCounts.get(item.deviceId)?.size ?? 0) > 1,
        historyStatus: item.isActive
          ? null
          : resetDeviceIds.has(String(item.id))
            ? 'RESET'
            : item.trustStatus === DeviceTrustStatus.BLOCKED
              ? 'BLOCKED'
              : 'UNVERIFIED',
      })),
      stats: activeStats,
      classes: classes
        .map(({ cohort }) => cohort)
        .filter((value): value is string => Boolean(value?.trim()))
        .filter(
          (value, index, values) =>
            values.findIndex(
              (candidate) => candidate.toLowerCase() === value.toLowerCase(),
            ) === index,
        ),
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
        trustedPermanentlyAt: true,
        trustedExceptionSessionId: true,
        trustedExceptionExpiresAt: true,
        trustedExceptionReason: true,
        trustedExceptionUsedAt: true,
        firstSeenAt: true,
        lastSeenAt: true,
      },
    });

    if (!device) return null;

    return {
      deviceId: device.deviceId,
      platform: device.platform,
      model: device.model,
      trustStatus: this.effectiveTrustStatus(device, new Date()),
      trustedExceptionSessionId: device.trustedExceptionSessionId,
      trustedExceptionExpiresAt:
        device.trustedExceptionExpiresAt?.toISOString() ?? null,
      trustedExceptionReason: device.trustedExceptionReason,
      trustedExceptionUsedAt:
        device.trustedExceptionUsedAt?.toISOString() ?? null,
      firstSeenAt: device.firstSeenAt.toISOString(),
      lastSeenAt: device.lastSeenAt.toISOString(),
    };
  }

  async approvePermanently(deviceId: number, actorUserId: number) {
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
    if (existing.trustStatus !== DeviceTrustStatus.UNVERIFIED) {
      throw new ConflictException({
        code: DeviceTrustErrorCode.DEVICE_ALREADY_RESOLVED,
        message: 'Chỉ có thể duyệt thiết bị đang chờ xác minh',
      });
    }

    await this.cacheStore.del(
      deviceTrustCacheKey(existing.userId, existing.deviceId),
    );
    const trustedPermanentlyAt = new Date();
    const result = await this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.registeredDevice.updateMany({
        where: {
          id: deviceId,
          isActive: true,
          trustStatus: DeviceTrustStatus.UNVERIFIED,
        },
        data: {
          trustStatus: DeviceTrustStatus.TRUSTED,
          trustedPermanentlyAt,
          blockedAt: null,
          trustedExceptionSessionId: null,
          trustedExceptionExpiresAt: null,
          trustedExceptionReason: null,
          trustedExceptionUsedAt: null,
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException({
          code: DeviceTrustErrorCode.DEVICE_ALREADY_RESOLVED,
          message: 'Thiết bị đã được xử lý hoặc không còn hoạt động',
        });
      }

      await transaction.auditLog.create({
        data: {
          actorUserId,
          action: 'DEVICE_TRUST_PERMANENTLY_APPROVED',
          entityType: 'RegisteredDevice',
          entityId: String(deviceId),
          metadata: {
            userCode: existing.user.code,
            deviceId: existing.deviceId,
            before: existing.trustStatus,
            after: DeviceTrustStatus.TRUSTED,
            trustedPermanentlyAt: trustedPermanentlyAt.toISOString(),
          },
        },
      });

      return {
        id: existing.id,
        userCode: existing.user.code,
        userFullname: existing.user.fullname,
        deviceId: existing.deviceId,
        trustStatus: DeviceTrustStatus.TRUSTED,
        trustedPermanentlyAt: trustedPermanentlyAt.toISOString(),
      };
    });
    await this.cacheStore.set(
      deviceTrustCacheKey(existing.userId, existing.deviceId),
      DeviceTrustStatus.TRUSTED,
      { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
    );
    return result;
  }

  private effectiveTrustStatus(
    device: {
      trustStatus: DeviceTrustStatus;
      trustedPermanentlyAt: Date | null;
      trustedExceptionSessionId: number | null;
      trustedExceptionExpiresAt: Date | null;
      trustedExceptionReason: string | null;
      trustedExceptionUsedAt: Date | null;
    },
    now: Date,
  ): DeviceTrustStatus {
    if (
      device.trustStatus === DeviceTrustStatus.TRUSTED &&
      device.trustedPermanentlyAt
    ) {
      return DeviceTrustStatus.TRUSTED;
    }
    if (
      device.trustStatus === DeviceTrustStatus.TRUSTED &&
      (!device.trustedExceptionSessionId ||
        !device.trustedExceptionExpiresAt ||
        device.trustedExceptionExpiresAt <= now ||
        !device.trustedExceptionReason?.trim() ||
        device.trustedExceptionUsedAt)
    ) {
      return DeviceTrustStatus.UNVERIFIED;
    }
    return device.trustStatus;
  }

  async updateTrust(
    deviceId: number,
    actorUserId: number,
    dto: UpdateDeviceTrustDto,
    actorRole: AuthenticatedUser['role'] = 'admin',
    sectionId?: number,
  ) {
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
    if (sectionId !== undefined) {
      await this.authorizeSectionDeviceAction(
        sectionId,
        deviceId,
        actorUserId,
        actorRole,
      );
      if (actorRole === 'organizer' && (dto.note?.trim().length ?? 0) < 5) {
        throw new BadRequestException({
          code: DeviceTrustErrorCode.NOTE_REQUIRED,
          message: 'A reason of at least 5 characters is required',
        });
      }
    }

    const now = new Date();
    let exceptionSession:
      | { id: number; closeAt: Date; createdBy: number; openAt: Date }
      | undefined;
    if (dto.trustStatus === DeviceTrustStatus.TRUSTED) {
      if (
        !dto.sessionId ||
        !dto.note?.trim() ||
        dto.note.trim().length < (actorRole === 'organizer' ? 5 : 3)
      ) {
        throw new BadRequestException({
          code: DeviceTrustErrorCode.EXCEPTION_DETAILS_REQUIRED,
          message:
            'A TRUSTED exception requires a session and a reason of at least 3 characters',
        });
      }

      const session = await this.prisma.attendanceSession.findUnique({
        where: { id: dto.sessionId },
        select: {
          id: true,
          openAt: true,
          closeAt: true,
          createdBy: true,
          status: true,
        },
      });
      if (
        !session ||
        session.status !== 'open' ||
        now < session.openAt ||
        now >= session.closeAt
      ) {
        throw new ConflictException({
          code: DeviceTrustErrorCode.EXCEPTION_SESSION_NOT_OPEN,
          message:
            'A TRUSTED exception requires a currently open attendance session',
        });
      }
      if (actorRole === 'organizer' && session.createdBy !== actorUserId) {
        throw new ForbiddenException({
          code: DeviceTrustErrorCode.EXCEPTION_SESSION_FORBIDDEN,
          message:
            'An organizer can only grant an exception for their own session',
        });
      }
      exceptionSession = session;
    }

    await this.cacheStore.del(
      deviceTrustCacheKey(existing.userId, existing.deviceId),
    );
    const result = await this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.registeredDevice.update({
        where: { id: deviceId },
        data: {
          trustStatus: dto.trustStatus,
          blockedAt:
            dto.trustStatus === DeviceTrustStatus.BLOCKED ? new Date() : null,
          trustedExceptionSessionId: exceptionSession?.id ?? null,
          trustedExceptionExpiresAt: exceptionSession?.closeAt ?? null,
          trustedExceptionReason:
            dto.trustStatus === DeviceTrustStatus.TRUSTED
              ? dto.note!.trim()
              : null,
          trustedExceptionUsedAt: null,
          trustedPermanentlyAt: null,
        },
      });
      await transaction.auditLog.create({
        data: {
          actorUserId,
          action:
            dto.trustStatus === DeviceTrustStatus.BLOCKED
              ? 'DEVICE_TRUST_BLOCKED'
              : dto.trustStatus === DeviceTrustStatus.UNVERIFIED
                ? 'DEVICE_TRUST_UNBLOCKED'
                : 'DEVICE_TRUST_UPDATED',
          entityType: 'RegisteredDevice',
          entityId: String(deviceId),
          metadata: {
            userCode: existing.user.code,
            deviceId: existing.deviceId,
            before: existing.trustStatus,
            after: updated.trustStatus,
            reason: dto.note?.trim() ?? null,
            actorRole,
            sectionId: sectionId ?? null,
            targetUserId: existing.userId,
            previousStatus: existing.trustStatus,
            nextStatus: updated.trustStatus,
            note: dto.note?.trim() ?? null,
            sessionId: exceptionSession?.id ?? null,
            expiresAt: exceptionSession?.closeAt.toISOString() ?? null,
            maxUses: exceptionSession ? 1 : 0,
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
        trustedExceptionSessionId: updated.trustedExceptionSessionId,
        trustedExceptionExpiresAt:
          updated.trustedExceptionExpiresAt?.toISOString() ?? null,
        trustedExceptionUsedAt:
          updated.trustedExceptionUsedAt?.toISOString() ?? null,
      };
    });
    await this.cacheStore.set(
      deviceTrustCacheKey(existing.userId, existing.deviceId),
      result.trustStatus,
      { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
    );
    return result;
  }

  /**
   * Cập nhật / thay thế thiết bị khi sinh viên đổi điện thoại mới
   */
  async replaceDevice(
    deviceId: number,
    actorUserId: number,
    dto: ReplaceDeviceDto,
    actorRole: AuthenticatedUser['role'] = 'admin',
    sectionId?: number,
  ) {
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
    if (sectionId !== undefined) {
      const scope = await this.authorizeSectionDeviceAction(
        sectionId,
        deviceId,
        actorUserId,
        actorRole,
      );
      if (actorRole === 'organizer') {
        if ((dto.note?.trim().length ?? 0) < 5) {
          throw new BadRequestException({
            code: DeviceTrustErrorCode.NOTE_REQUIRED,
            message: 'A reason of at least 5 characters is required',
          });
        }
        await this.assertOrganizerChangeLimit(scope.userId, scope.termId);
      }
    }

    const newDeviceId = dto.newDeviceId?.trim() || existing.deviceId;
    if (dto.trustStatus === DeviceTrustStatus.TRUSTED) {
      throw new BadRequestException({
        code: DeviceTrustErrorCode.EXCEPTION_SESSION_REQUIRED,
        message:
          'TRUSTED exceptions can only be granted for a specific open session',
      });
    }
    const newTrustStatus =
      dto.trustStatus ??
      (newDeviceId === existing.deviceId
        ? existing.trustStatus === DeviceTrustStatus.TRUSTED
          ? DeviceTrustStatus.UNVERIFIED
          : existing.trustStatus
        : DeviceTrustStatus.UNVERIFIED);
    const newModel = dto.newModel?.trim() || existing.model;
    const newPlatform = dto.newPlatform?.trim() || existing.platform;

    if (newDeviceId !== existing.deviceId) {
      await this.cacheStore.del(deviceBindingCacheKey(existing.userId));
    } else {
      await this.cacheStore.del(
        deviceTrustCacheKey(existing.userId, existing.deviceId),
      );
    }
    const result = await this.prisma
      .$transaction(async (transaction) => {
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
              trustedPermanentlyAt: null,
              blockedAt: now,
              trustedExceptionSessionId: null,
              trustedExceptionExpiresAt: null,
              trustedExceptionReason: null,
              trustedExceptionUsedAt: null,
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
                  trustedExceptionSessionId: null,
                  trustedExceptionExpiresAt: null,
                  trustedExceptionReason: null,
                  trustedExceptionUsedAt: null,
                  trustedPermanentlyAt: null,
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
                  trustedExceptionSessionId: null,
                  trustedExceptionExpiresAt: null,
                  trustedExceptionReason: null,
                  trustedExceptionUsedAt: null,
                  trustedPermanentlyAt: null,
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
                newTrustStatus === DeviceTrustStatus.BLOCKED
                  ? new Date()
                  : null,
              trustedExceptionSessionId: null,
              trustedExceptionExpiresAt: null,
              trustedExceptionReason: null,
              trustedExceptionUsedAt: null,
              trustedPermanentlyAt: null,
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
              targetUserId: existing.userId,
              actorRole,
              sectionId: sectionId ?? null,
              oldDeviceId: existing.deviceId,
              oldModel: existing.model,
              newDeviceId: updated.deviceId,
              newModel: updated.model,
              previousStatus: existing.trustStatus,
              nextStatus: updated.trustStatus,
              trustStatus: updated.trustStatus,
              note: dto.note?.trim() || null,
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
      })
      .catch((error: unknown) => {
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
        this.cacheStore.set(
          deviceTrustCacheKey(existing.userId, existing.deviceId),
          DeviceTrustStatus.BLOCKED,
          { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
        ),
        this.cacheStore.set(
          deviceBindingCacheKey(existing.userId),
          newDeviceId,
          { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
        ),
      ]);
    }
    await this.cacheStore.set(
      deviceTrustCacheKey(existing.userId, newDeviceId),
      result.trustStatus,
      { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
    );
    return result;
  }

  /**
   * Đặt lại (reset/xóa) thiết bị để sinh viên tự do liên kết điện thoại mới trong lần điểm danh tới
   */
  async resetDevice(
    deviceId: number,
    actorUserId: number,
    note?: string,
    actorRole: AuthenticatedUser['role'] = 'admin',
    sectionId?: number,
  ) {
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
    if (sectionId !== undefined) {
      const scope = await this.authorizeSectionDeviceAction(
        sectionId,
        deviceId,
        actorUserId,
        actorRole,
      );
      if (actorRole === 'organizer') {
        if ((note?.trim().length ?? 0) < 5) {
          throw new BadRequestException({
            code: DeviceTrustErrorCode.NOTE_REQUIRED,
            message: 'A reason of at least 5 characters is required',
          });
        }
        await this.assertOrganizerChangeLimit(scope.userId, scope.termId);
      }
    }

    await this.cacheStore.del(deviceBindingCacheKey(existing.userId));
    await this.cacheStore.del(
      deviceTrustCacheKey(existing.userId, existing.deviceId),
    );
    const result = await this.prisma.$transaction(async (transaction) => {
      await transaction.registeredDevice.update({
        where: { id: deviceId },
        data: {
          isActive: false,
          trustedPermanentlyAt: null,
          trustedExceptionSessionId: null,
          trustedExceptionExpiresAt: null,
          trustedExceptionReason: null,
          trustedExceptionUsedAt: null,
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
            targetUserId: existing.userId,
            actorRole,
            sectionId: sectionId ?? null,
            oldDeviceId: existing.deviceId,
            oldModel: existing.model,
            previousStatus: existing.trustStatus,
            nextStatus: DeviceTrustStatus.BLOCKED,
            note: note?.trim() || null,
          },
        },
      });

      return {
        message:
          'Đã gỡ thiết bị khỏi tài khoản. Sinh viên có thể liên kết điện thoại mới trong lần điểm danh tới.',
        userCode: existing.user.code,
        userFullname: existing.user.fullname,
      };
    });
    await Promise.all([
      this.cacheStore.set(
        deviceTrustCacheKey(existing.userId, existing.deviceId),
        DeviceTrustStatus.BLOCKED,
        { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
      ),
      this.cacheStore.set(deviceBindingCacheKey(existing.userId), 'NONE', {
        ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS,
      }),
    ]);
    return result;
  }
}
