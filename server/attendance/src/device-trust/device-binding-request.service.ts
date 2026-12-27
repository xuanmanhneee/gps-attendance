import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  DeviceBindingRequestStatus,
  DeviceTrustStatus,
  Prisma,
} from '@prisma/client';
import { DeviceTrustErrorCode } from '@gps-attendance/shared';
import type {
  AdminDeviceBindingRequestResponse,
  DeviceBindingRequestPayload,
  DeviceBindingRequestResponse,
} from '@gps-attendance/shared';
import { PrismaService } from '../common/database/prisma.service';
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
export class DeviceBindingRequestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    @Optional() private readonly scopeService?: ScopeService,
    @Optional() private readonly redisCacheService?: RedisCacheService,
  ) {}

  private get cacheStore(): RedisCacheService | RedisService {
    return this.redisCacheService ?? this.redisService;
  }

  private async authorizeSectionRequest(
    sectionId: number,
    requestId: number,
    actor: AuthenticatedUser,
  ): Promise<{ userId: number; termId: number }> {
    if (!this.scopeService) {
      throw new Error('Course scope service is not configured');
    }
    const section = await this.scopeService.assertCanManageSectionDeviceTrust(
      actor,
      sectionId,
    );
    const request = await this.scopeService.assertBindingRequestInSection(
      sectionId,
      requestId,
    );
    return { userId: request.userId, termId: section.termId };
  }

  async getLatestForUser(
    userId: number,
  ): Promise<DeviceBindingRequestResponse | null> {
    const request = await this.prisma.deviceBindingRequest.findFirst({
      where: { userId },
      orderBy: { requestedAt: 'desc' },
    });
    return request ? this.toResponse(request) : null;
  }

  async submit(
    userId: number,
    dto: DeviceBindingRequestPayload,
  ): Promise<DeviceBindingRequestResponse> {
    const deviceId = dto.deviceId.trim();
    const reason = dto.reason.trim();
    if (!deviceId || reason.length < 3) {
      throw new BadRequestException({
        code: DeviceTrustErrorCode.BINDING_REQUEST_REASON_REQUIRED,
        message: 'Mã thiết bị và lý do yêu cầu là bắt buộc',
      });
    }

    const existingDevice = await this.prisma.registeredDevice.findFirst({
      where: { userId, deviceId, isActive: true },
      select: { id: true },
    });
    if (existingDevice) {
      throw new ConflictException({
        code: DeviceTrustErrorCode.DEVICE_ALREADY_LINKED,
        message: 'Thiết bị này đã được gắn với tài khoản',
      });
    }

    const pending = await this.prisma.deviceBindingRequest.findUnique({
      where: { pendingUserId: userId },
    });
    if (pending) return this.toResponse(pending);

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const request = await transaction.deviceBindingRequest.create({
          data: {
            userId,
            deviceId,
            platform: dto.platform,
            model: dto.model?.trim() || null,
            reason,
            status: DeviceBindingRequestStatus.PENDING,
            pendingUserId: userId,
            pendingDeviceId: deviceId,
          },
        });

        await transaction.auditLog.create({
          data: {
            actorUserId: userId,
            action: 'DEVICE_BINDING_REQUEST_SUBMITTED',
            entityType: 'DeviceBindingRequest',
            entityId: String(request.id),
            metadata: {
              deviceId,
              platform: dto.platform,
              model: dto.model?.trim() || null,
              reason,
            },
          },
        });

        return this.toResponse(request);
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const [userRequest, deviceRequest] = await Promise.all([
          this.prisma.deviceBindingRequest.findUnique({
            where: { pendingUserId: userId },
          }),
          this.prisma.deviceBindingRequest.findUnique({
            where: { pendingDeviceId: deviceId },
          }),
        ]);
        if (userRequest) return this.toResponse(userRequest);
        if (deviceRequest) {
          throw new ConflictException({
            code: DeviceTrustErrorCode.BINDING_REQUEST_DEVICE_PENDING,
            message: 'Thiết bị đang có yêu cầu gắn với tài khoản khác',
          });
        }
      }
      throw error;
    }
  }

  async listPending(): Promise<AdminDeviceBindingRequestResponse[]> {
    const requests = await this.prisma.deviceBindingRequest.findMany({
      where: { status: DeviceBindingRequestStatus.PENDING },
      orderBy: { requestedAt: 'asc' },
      include: {
        requester: {
          select: { id: true, code: true, fullname: true, email: true },
        },
      },
    });

    return requests.map((request) => ({
      ...this.toResponse(request),
      userId: request.requester.id,
      userCode: request.requester.code,
      userFullname: request.requester.fullname,
      userEmail: request.requester.email,
    }));
  }

  async approve(
    requestId: number,
    reviewerUserId: number,
    sectionContext?: {
      sectionId: number;
      actor: AuthenticatedUser;
      note?: string;
    },
  ): Promise<DeviceBindingRequestResponse> {
    const target = sectionContext
      ? await this.authorizeSectionRequest(
          sectionContext.sectionId,
          requestId,
          sectionContext.actor,
        )
      : undefined;
    const note = sectionContext?.note?.trim();
    if (
      sectionContext?.actor.role === 'organizer' &&
      (note?.length ?? 0) < 5
    ) {
      throw new BadRequestException({
        code: DeviceTrustErrorCode.NOTE_REQUIRED,
        message: 'A reason of at least 5 characters is required',
      });
    }
    const requestToApprove = await this.prisma.deviceBindingRequest.findUnique({
      where: { id: requestId },
      select: { userId: true, deviceId: true, status: true },
    });
    if (!requestToApprove) {
      throw new NotFoundException({
        code: DeviceTrustErrorCode.BINDING_REQUEST_NOT_FOUND,
        message: 'Không tìm thấy yêu cầu gắn thiết bị',
      });
    }
    if (target && requestToApprove.userId !== target.userId) {
      throw new ConflictException({
        code: DeviceTrustErrorCode.BINDING_REQUEST_ALREADY_RESOLVED,
        message: 'The request no longer belongs to the authorized student',
      });
    }
    if (requestToApprove.status !== DeviceBindingRequestStatus.PENDING) {
      throw this.alreadyResolvedException();
    }

    await Promise.all([
      this.cacheStore.del(deviceBindingCacheKey(requestToApprove.userId)),
      this.cacheStore.del(
        deviceTrustCacheKey(requestToApprove.userId, requestToApprove.deviceId),
      ),
    ]);

    try {
      const approved = await this.prisma.$transaction(
        async (transaction) => {
          const request = await transaction.deviceBindingRequest.findUnique({
            where: { id: requestId },
            include: {
              requester: {
                select: { id: true, code: true, fullname: true },
              },
            },
          });
          if (!request) {
            throw new NotFoundException({
              code: DeviceTrustErrorCode.BINDING_REQUEST_NOT_FOUND,
              message: 'Không tìm thấy yêu cầu gắn thiết bị',
            });
          }
          if (target && request.userId !== target.userId) {
            throw new ConflictException({
              code: DeviceTrustErrorCode.BINDING_REQUEST_ALREADY_RESOLVED,
              message: 'The request no longer belongs to the authorized student',
            });
          }
          if (request.status !== DeviceBindingRequestStatus.PENDING) {
            throw this.alreadyResolvedException();
          }

          const activeOwner = await transaction.registeredDevice.findFirst({
            where: { deviceId: request.deviceId, isActive: true },
            select: { id: true, userId: true },
          });
          if (activeOwner && activeOwner.userId !== request.userId) {
            throw new ConflictException({
              code: DeviceTrustErrorCode.DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT,
              message:
                'Thiết bị đang được gắn với tài khoản khác; cần gỡ liên kết trước khi duyệt',
            });
          }

          const activeDevice = await transaction.registeredDevice.findFirst({
            where: { userId: request.userId, isActive: true },
          });
          if (
            sectionContext?.actor.role === 'organizer' &&
            activeDevice &&
            activeDevice.deviceId !== request.deviceId &&
            target
          ) {
            await this.assertOrganizerChangeLimit(
              transaction,
              target.userId,
              target.termId,
            );
          }
          const trustedPermanentlyAt = new Date();
          let linkedDevice: { id: number; trustStatus: DeviceTrustStatus };

          if (activeDevice?.deviceId === request.deviceId) {
            linkedDevice = await transaction.registeredDevice.update({
              where: { id: activeDevice.id },
              data: {
                trustStatus: DeviceTrustStatus.TRUSTED,
                trustedPermanentlyAt,
                blockedAt: null,
                trustedExceptionSessionId: null,
                trustedExceptionExpiresAt: null,
                trustedExceptionReason: null,
                trustedExceptionUsedAt: null,
                lastSeenAt: new Date(),
              },
              select: { id: true, trustStatus: true },
            });
          } else {
            if (activeDevice) {
              const now = new Date();
              await transaction.registeredDevice.update({
                where: { id: activeDevice.id },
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
            }

            const historicalDevice =
              await transaction.registeredDevice.findUnique({
                where: {
                  userId_deviceId: {
                    userId: request.userId,
                    deviceId: request.deviceId,
                  },
                },
              });
            const now = new Date();
            linkedDevice = historicalDevice
              ? await transaction.registeredDevice.update({
                  where: { id: historicalDevice.id },
                  data: {
                    isActive: true,
                    platform: request.platform,
                    model: request.model,
                    trustStatus: DeviceTrustStatus.TRUSTED,
                    trustedPermanentlyAt,
                    blockedAt: null,
                    trustedExceptionSessionId: null,
                    trustedExceptionExpiresAt: null,
                    trustedExceptionReason: null,
                    trustedExceptionUsedAt: null,
                    lastSeenAt: now,
                  },
                  select: { id: true, trustStatus: true },
                })
              : await transaction.registeredDevice.create({
                  data: {
                    userId: request.userId,
                    deviceId: request.deviceId,
                    platform: request.platform,
                    model: request.model,
                    trustStatus: DeviceTrustStatus.TRUSTED,
                    trustedPermanentlyAt,
                    isActive: true,
                    lastSeenAt: now,
                  },
                  select: { id: true, trustStatus: true },
                });
          }

          const reviewedAt = new Date();
          const updatedRequest =
            await transaction.deviceBindingRequest.updateMany({
              where: {
                id: request.id,
                status: DeviceBindingRequestStatus.PENDING,
              },
              data: {
                status: DeviceBindingRequestStatus.APPROVED,
                reviewerUserId,
                reviewedAt,
                reviewerNote: note ?? null,
                pendingUserId: null,
                pendingDeviceId: null,
              },
            });
          if (updatedRequest.count !== 1) {
            throw this.alreadyResolvedException();
          }

          await transaction.auditLog.create({
            data: {
              actorUserId: reviewerUserId,
              action: 'DEVICE_BINDING_REQUEST_APPROVED',
              entityType: 'DeviceBindingRequest',
              entityId: String(request.id),
              metadata: {
                userId: request.userId,
                userCode: request.requester.code,
                oldDeviceId:
                  activeDevice?.deviceId === request.deviceId
                    ? null
                    : (activeDevice?.deviceId ?? null),
                newDeviceId: request.deviceId,
                registeredDeviceId: linkedDevice.id,
                trustStatus: linkedDevice.trustStatus,
                trustedPermanentlyAt: trustedPermanentlyAt.toISOString(),
                reason: request.reason,
                actorRole: sectionContext?.actor.role ?? 'admin',
                sectionId: sectionContext?.sectionId ?? null,
                targetUserId: request.userId,
                isDeviceReplacement:
                  activeDevice !== null &&
                  activeDevice.deviceId !== request.deviceId,
                previousStatus: DeviceBindingRequestStatus.PENDING,
                nextStatus: DeviceBindingRequestStatus.APPROVED,
                note: note ?? null,
              },
            },
          });

          return {
            ...request,
            status: DeviceBindingRequestStatus.APPROVED,
            reviewerUserId,
            reviewedAt,
            reviewerNote: note ?? null,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );

      await Promise.all([
        this.cacheStore.set(
          deviceBindingCacheKey(approved.userId),
          approved.deviceId,
          { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
        ),
        this.cacheStore.set(
          deviceTrustCacheKey(approved.userId, approved.deviceId),
          DeviceTrustStatus.TRUSTED,
          { ttlSec: DEVICE_TRUST_CACHE_TTL_SECONDS },
        ),
      ]);
      return this.toResponse(approved);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException({
          code: DeviceTrustErrorCode.DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT,
          message:
            'Thiết bị đang được gắn với tài khoản khác; cần gỡ liên kết trước khi duyệt',
        });
      }
      throw error;
    }
  }

  async reject(
    requestId: number,
    reviewerUserId: number,
    note?: string,
    sectionContext?: { sectionId: number; actor: AuthenticatedUser },
  ): Promise<DeviceBindingRequestResponse> {
    const target = sectionContext
      ? await this.authorizeSectionRequest(
          sectionContext.sectionId,
          requestId,
          sectionContext.actor,
        )
      : undefined;
    if (
      sectionContext?.actor.role === 'organizer' &&
      (note?.trim().length ?? 0) < 5
    ) {
      throw new BadRequestException({
        code: DeviceTrustErrorCode.NOTE_REQUIRED,
        message: 'A reason of at least 5 characters is required',
      });
    }
    return this.prisma.$transaction(async (transaction) => {
      const request = await transaction.deviceBindingRequest.findUnique({
        where: { id: requestId },
      });
      if (!request) {
        throw new NotFoundException({
          code: DeviceTrustErrorCode.BINDING_REQUEST_NOT_FOUND,
          message: 'Không tìm thấy yêu cầu gắn thiết bị',
        });
      }
      if (target && request.userId !== target.userId) {
        throw new ConflictException({
          code: DeviceTrustErrorCode.BINDING_REQUEST_ALREADY_RESOLVED,
          message: 'The request no longer belongs to the authorized student',
        });
      }
      if (request.status !== DeviceBindingRequestStatus.PENDING) {
        throw this.alreadyResolvedException();
      }

      const reviewedAt = new Date();
      const updatedRequest = await transaction.deviceBindingRequest.updateMany({
        where: {
          id: request.id,
          status: DeviceBindingRequestStatus.PENDING,
        },
        data: {
          status: DeviceBindingRequestStatus.REJECTED,
          reviewerUserId,
          reviewedAt,
          reviewerNote: note?.trim() || null,
          pendingUserId: null,
          pendingDeviceId: null,
        },
      });
      if (updatedRequest.count !== 1) {
        throw this.alreadyResolvedException();
      }

      await transaction.auditLog.create({
        data: {
          actorUserId: reviewerUserId,
          action: 'DEVICE_BINDING_REQUEST_REJECTED',
          entityType: 'DeviceBindingRequest',
          entityId: String(request.id),
          metadata: {
            userId: request.userId,
            deviceId: request.deviceId,
            reason: request.reason,
            reviewerNote: note?.trim() || null,
            actorRole: sectionContext?.actor.role ?? 'admin',
            sectionId: sectionContext?.sectionId ?? null,
            targetUserId: request.userId,
            previousStatus: DeviceBindingRequestStatus.PENDING,
            nextStatus: DeviceBindingRequestStatus.REJECTED,
            note: note?.trim() || null,
          },
        },
      });

      return this.toResponse({
        ...request,
        status: DeviceBindingRequestStatus.REJECTED,
        reviewedAt,
        reviewerNote: note?.trim() || null,
      });
    });
  }

  async batchReview(
    sectionId: number,
    actor: AuthenticatedUser,
    requestIds: number[],
    action: 'approve' | 'reject',
    note?: string,
  ): Promise<{
    results: Array<{
      requestId: number;
      success: boolean;
      status?: 'APPROVED' | 'REJECTED';
      message?: string;
    }>;
    succeededCount: number;
    failedCount: number;
  }> {
    const results: Array<{
      requestId: number;
      success: boolean;
      status?: 'APPROVED' | 'REJECTED';
      message?: string;
    }> = [];
    for (const requestId of requestIds) {
      try {
        const request =
          action === 'approve'
            ? await this.approve(requestId, actor.userId, {
                sectionId,
                actor,
                note,
              })
            : await this.reject(requestId, actor.userId, note, {
                sectionId,
                actor,
              });
        results.push({
          requestId,
          success: true,
          status: action === 'approve' ? 'APPROVED' : 'REJECTED',
        });
      } catch (error) {
        if (!(error instanceof HttpException)) {
          throw error;
        }
        const response = error.getResponse();
        const message =
          typeof response === 'string'
            ? response
            : response &&
                typeof response === 'object' &&
                'message' in response &&
                typeof response.message === 'string'
              ? response.message
              : error.message;
        results.push({ requestId, success: false, message });
      }
    }

    const succeededCount = results.filter(({ success }) => success).length;
    return {
      results,
      succeededCount,
      failedCount: results.length - succeededCount,
    };
  }

  private toResponse(request: {
    id: number;
    deviceId: string;
    platform: string;
    model: string | null;
    reason: string;
    status: DeviceBindingRequestStatus;
    requestedAt: Date;
    reviewedAt: Date | null;
    reviewerNote: string | null;
  }): DeviceBindingRequestResponse {
    return {
      id: request.id,
      deviceId: request.deviceId,
      platform: request.platform,
      model: request.model,
      reason: request.reason,
      status: request.status,
      requestedAt: request.requestedAt.toISOString(),
      reviewedAt: request.reviewedAt?.toISOString() ?? null,
      reviewerNote: request.reviewerNote,
    };
  }

  private async assertOrganizerChangeLimit(
    transaction: Prisma.TransactionClient,
    targetUserId: number,
    termId: number,
  ): Promise<void> {
    const term = await transaction.academicTerm.findUnique({
      where: { id: termId },
      select: { startDate: true, endDate: true },
    });
    if (!term) {
      throw new NotFoundException('Academic term was not found');
    }
    const endExclusive = new Date(term.endDate);
    endExclusive.setDate(endExclusive.getDate() + 1);
    const logs = await transaction.auditLog.findMany({
      where: {
        action: {
          in: [
            'DEVICE_RESET_ALLOWED_CHANGE',
            'DEVICE_REPLACED_FOR_STUDENT',
            'DEVICE_BINDING_REQUEST_APPROVED',
          ],
        },
        createdAt: { gte: term.startDate, lt: endExclusive },
      },
      select: { action: true, metadata: true },
    });
    const usedChanges = logs.filter(({ action, metadata }) => {
      if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
        return false;
      }
      return (
        metadata.targetUserId === targetUserId &&
        metadata.actorRole === 'organizer' &&
        (action === 'DEVICE_RESET_ALLOWED_CHANGE' ||
          action === 'DEVICE_REPLACED_FOR_STUDENT' ||
          (action === 'DEVICE_BINDING_REQUEST_APPROVED' &&
            metadata.isDeviceReplacement === true))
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

  private alreadyResolvedException(): ConflictException {
    return new ConflictException({
      code: DeviceTrustErrorCode.BINDING_REQUEST_ALREADY_RESOLVED,
      message: 'Yêu cầu này đã được xử lý',
    });
  }
}
