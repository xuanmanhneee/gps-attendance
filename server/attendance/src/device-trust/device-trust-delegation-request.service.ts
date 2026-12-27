import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DeviceTrustDelegationRequestStatus, Prisma } from '@prisma/client';
import {
  CourseScopeErrorCode,
  DeviceTrustErrorCode,
} from '@gps-attendance/shared';
import { PrismaService } from '../common/database/prisma.service';
import { ScopeService } from '../course-scope/scope.service';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';

@Injectable()
export class DeviceTrustDelegationRequestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scopeService: ScopeService,
  ) {}

  async submit(sectionId: number, actor: AuthenticatedUser, note?: string) {
    await this.scopeService.assertCanManageSection(actor, sectionId);
    const requestNote = note?.trim() ?? '';
    if (actor.role === 'organizer' && requestNote.length < 5) {
      throw new BadRequestException({
        code: DeviceTrustErrorCode.NOTE_REQUIRED,
        message: 'Nhập lý do yêu cầu ít nhất 5 ký tự.',
      });
    }
    const section = await this.prisma.courseSection.findUnique({
      where: { id: sectionId },
      select: { id: true, code: true, allowOrganizerDeviceTrust: true },
    });
    if (!section) {
      throw new NotFoundException({
        code: CourseScopeErrorCode.SECTION_NOT_FOUND,
        message: 'Không tìm thấy lớp học phần.',
      });
    }
    if (section.allowOrganizerDeviceTrust) {
      throw new ConflictException({
        code: DeviceTrustErrorCode.DELEGATION_ALREADY_ENABLED,
        message: 'Lớp này đã bật quyền quản lý thiết bị cho giảng viên.',
      });
    }

    const existing = await this.prisma.deviceTrustDelegationRequest.findFirst({
      where: {
        sectionId,
        status: DeviceTrustDelegationRequestStatus.PENDING,
      },
    });
    if (existing) return this.toSectionRequestResponse(existing);

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const request = await transaction.deviceTrustDelegationRequest.create({
          data: {
            sectionId,
            pendingSectionId: sectionId,
            requesterUserId: actor.userId,
            requestNote: requestNote || null,
          },
        });
        await transaction.auditLog.create({
          data: {
            actorUserId: actor.userId,
            action: 'DEVICE_TRUST_DELEGATION_REQUEST_SUBMITTED',
            entityType: 'CourseSection',
            entityId: String(sectionId),
            metadata: {
              requestId: request.id,
              sectionCode: section.code,
              requestNote: request.requestNote,
            },
          },
        });
        return this.toSectionRequestResponse(request);
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const pending =
          await this.prisma.deviceTrustDelegationRequest.findFirst({
            where: {
              sectionId,
              status: DeviceTrustDelegationRequestStatus.PENDING,
            },
          });
        if (pending) return this.toSectionRequestResponse(pending);
      }
      throw error;
    }
  }

  async getLatestForSection(sectionId: number, actor: AuthenticatedUser) {
    await this.scopeService.assertCanManageSection(actor, sectionId);
    const request = await this.prisma.deviceTrustDelegationRequest.findFirst({
      where: { sectionId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        requestNote: true,
        reviewerNote: true,
        createdAt: true,
        reviewedAt: true,
      },
    });
    return request ? this.toSectionRequestResponse(request) : null;
  }

  async listPending() {
    const requests = await this.prisma.deviceTrustDelegationRequest.findMany({
      where: { status: DeviceTrustDelegationRequestStatus.PENDING },
      orderBy: { createdAt: 'asc' },
      include: {
        section: {
          select: {
            id: true,
            code: true,
            course: { select: { code: true, name: true } },
            term: {
              select: { name: true, academicYear: true, semester: true },
            },
          },
        },
        requester: { select: { id: true, code: true, fullname: true } },
      },
    });
    return requests.map((request) => ({
      id: request.id,
      section: request.section,
      requester: request.requester,
      requestNote: request.requestNote,
      createdAt: request.createdAt.toISOString(),
    }));
  }

  async review(
    requestId: number,
    reviewerUserId: number,
    action: 'approve' | 'reject',
    note?: string,
  ) {
    const existing = await this.prisma.deviceTrustDelegationRequest.findUnique({
      where: { id: requestId },
      include: {
        section: {
          select: {
            id: true,
            code: true,
            allowOrganizerDeviceTrust: true,
          },
        },
      },
    });
    if (!existing) {
      throw new NotFoundException({
        code: DeviceTrustErrorCode.DELEGATION_REQUEST_NOT_FOUND,
        message: 'Không tìm thấy yêu cầu ủy quyền.',
      });
    }
    if (existing.status !== DeviceTrustDelegationRequestStatus.PENDING) {
      throw this.alreadyResolvedException();
    }

    return this.prisma.$transaction(async (transaction) => {
      const nextStatus =
        action === 'approve'
          ? DeviceTrustDelegationRequestStatus.APPROVED
          : DeviceTrustDelegationRequestStatus.REJECTED;
      const delegationEnabled =
        action === 'approve' || existing.section.allowOrganizerDeviceTrust;
      const reviewedAt = new Date();
      const updated = await transaction.deviceTrustDelegationRequest.updateMany(
        {
          where: {
            id: requestId,
            status: DeviceTrustDelegationRequestStatus.PENDING,
          },
          data: {
            status: nextStatus,
            pendingSectionId: null,
            reviewerUserId,
            reviewerNote: note?.trim() || null,
            reviewedAt,
          },
        },
      );
      if (updated.count !== 1) {
        throw this.alreadyResolvedException();
      }
      if (action === 'approve') {
        await transaction.courseSection.update({
          where: { id: existing.section.id },
          data: { allowOrganizerDeviceTrust: true },
        });
      }
      await transaction.auditLog.create({
        data: {
          actorUserId: reviewerUserId,
          action:
            action === 'approve'
              ? 'DEVICE_TRUST_DELEGATION_REQUEST_APPROVED'
              : 'DEVICE_TRUST_DELEGATION_REQUEST_REJECTED',
          entityType: 'CourseSection',
          entityId: String(existing.section.id),
          metadata: {
            requestId,
            sectionCode: existing.section.code,
            requesterUserId: existing.requesterUserId,
            reviewerNote: note?.trim() || null,
            previousStatus: DeviceTrustDelegationRequestStatus.PENDING,
            nextStatus,
            previousDelegationEnabled:
              existing.section.allowOrganizerDeviceTrust,
            delegationEnabled,
          } satisfies Prisma.InputJsonObject,
        },
      });
      return {
        id: requestId,
        sectionId: existing.section.id,
        status: nextStatus,
        allowOrganizerDeviceTrust: delegationEnabled,
        reviewedAt: reviewedAt.toISOString(),
      };
    });
  }

  private toSectionRequestResponse(request: {
    id: number;
    status: DeviceTrustDelegationRequestStatus;
    requestNote: string | null;
    reviewerNote: string | null;
    createdAt: Date;
    reviewedAt: Date | null;
  }) {
    return {
      id: request.id,
      status: request.status,
      requestNote: request.requestNote,
      reviewerNote: request.reviewerNote,
      createdAt: request.createdAt.toISOString(),
      reviewedAt: request.reviewedAt?.toISOString() ?? null,
    };
  }

  private alreadyResolvedException(): ConflictException {
    return new ConflictException({
      code: DeviceTrustErrorCode.DELEGATION_REQUEST_ALREADY_RESOLVED,
      message: 'Yêu cầu này đã được xử lý.',
    });
  }
}
