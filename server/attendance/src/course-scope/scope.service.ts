import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CourseScopeErrorCode,
  DeviceTrustErrorCode,
} from '@gps-attendance/shared';
import { PrismaService } from '../common/database/prisma.service';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';

const parsePositiveId = (value: string | number): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new BadRequestException({
      code: CourseScopeErrorCode.FORBIDDEN,
      message: 'Invalid scope identifier',
    });
  }
  return parsed;
};

@Injectable()
export class ScopeService {
  constructor(private readonly prisma: PrismaService) {}

  async assertCanManageSection(
    user: AuthenticatedUser,
    sectionId: string | number,
  ): Promise<void> {
    if (user.role === 'admin') return;
    const id = parsePositiveId(sectionId);
    const section = await this.prisma.courseSection.findUnique({
      where: { id },
      select: {
        lecturerId: true,
        lecturers: { select: { userId: true } },
      },
    });
    if (!section) {
      throw new NotFoundException({
        code: CourseScopeErrorCode.SECTION_NOT_FOUND,
        message: 'Course section was not found',
      });
    }
    if (
      user.role !== 'organizer' ||
      (section.lecturerId !== user.userId &&
        !(section.lecturers ?? []).some(({ userId }) => userId === user.userId))
    ) {
      throw new ForbiddenException({
        code: CourseScopeErrorCode.FORBIDDEN,
        message: 'You cannot manage this course section',
      });
    }
  }

  async assertCanManageSectionDeviceTrust(
    user: AuthenticatedUser,
    sectionId: string | number,
  ): Promise<{ id: number; termId: number }> {
    const id = parsePositiveId(sectionId);
    const section = await this.prisma.courseSection.findUnique({
      where: { id },
      select: {
        id: true,
        termId: true,
        lecturerId: true,
        lecturers: { select: { userId: true } },
        allowOrganizerDeviceTrust: true,
      },
    });
    if (!section) {
      throw new NotFoundException({
        code: CourseScopeErrorCode.SECTION_NOT_FOUND,
        message: 'Course section was not found',
      });
    }
    if (
      user.role !== 'admin' &&
      (user.role !== 'organizer' ||
        (section.lecturerId !== user.userId &&
          !(section.lecturers ?? []).some(
            ({ userId }) => userId === user.userId,
          )))
    ) {
      throw new ForbiddenException({
        code: CourseScopeErrorCode.FORBIDDEN,
        message: 'You cannot manage this course section',
      });
    }
    if (user.role === 'organizer' && !section.allowOrganizerDeviceTrust) {
      throw new ForbiddenException({
        code: DeviceTrustErrorCode.ORGANIZER_DELEGATION_DISABLED,
        message: 'Device trust actions must be handled by an administrator',
      });
    }
    return { id: section.id, termId: section.termId };
  }

  async assertCanManageSession(
    user: AuthenticatedUser,
    sessionId: string | number,
  ): Promise<void> {
    if (user.role === 'admin') return;
    const id = parsePositiveId(sessionId);
    const session = await this.prisma.attendanceSession.findUnique({
      where: { id },
      select: {
        createdBy: true,
        courseSection: {
          select: {
            lecturerId: true,
            lecturers: { select: { userId: true } },
          },
        },
      },
    });
    if (!session) {
      throw new NotFoundException({
        code: CourseScopeErrorCode.SESSION_NOT_FOUND,
        message: 'Attendance session was not found',
      });
    }
    if (
      user.role !== 'organizer' ||
      (session.createdBy !== user.userId &&
        session.courseSection?.lecturerId !== user.userId &&
        !(session.courseSection?.lecturers ?? []).some(
          ({ userId }) => userId === user.userId,
        ))
    ) {
      throw new ForbiddenException({
        code: CourseScopeErrorCode.FORBIDDEN,
        message: 'You cannot manage this attendance session',
      });
    }
  }

  async assertParticipantInSection(
    sectionId: string | number,
    participantUserId: string | number,
  ): Promise<void> {
    const courseSectionId = parsePositiveId(sectionId);
    const userId = parsePositiveId(participantUserId);
    const section = await this.prisma.courseSection.findUnique({
      where: { id: courseSectionId },
      select: { id: true },
    });
    if (!section) {
      throw new NotFoundException({
        code: CourseScopeErrorCode.SECTION_NOT_FOUND,
        message: 'Course section was not found',
      });
    }
    const enrollment = await this.prisma.classEnrollment.findUnique({
      where: {
        courseSectionId_userId: {
          courseSectionId,
          userId,
        },
      },
      select: { status: true },
    });
    if (!enrollment || enrollment.status !== 'active') {
      throw new ForbiddenException({
        code: CourseScopeErrorCode.PARTICIPANT_NOT_ENROLLED,
        message: 'The student is not actively enrolled in this course section',
      });
    }
  }

  async assertDeviceInSection(
    sectionId: string | number,
    deviceId: string | number,
  ): Promise<{ userId: number }> {
    const id = parsePositiveId(deviceId);
    const device = await this.prisma.registeredDevice.findUnique({
      where: { id },
      select: { userId: true },
    });
    if (!device) {
      throw new NotFoundException({
        code: CourseScopeErrorCode.DEVICE_NOT_FOUND,
        message: 'Registered device was not found',
      });
    }
    await this.assertParticipantInSection(sectionId, device.userId);
    return device;
  }

  async assertBindingRequestInSection(
    sectionId: string | number,
    requestId: string | number,
  ): Promise<{ userId: number }> {
    const id = parsePositiveId(requestId);
    const request = await this.prisma.deviceBindingRequest.findUnique({
      where: { id },
      select: { userId: true },
    });
    if (!request) {
      throw new NotFoundException({
        code: CourseScopeErrorCode.REQUEST_NOT_FOUND,
        message: 'Device binding request was not found',
      });
    }
    await this.assertParticipantInSection(sectionId, request.userId);
    return request;
  }

  async assertCanManageAttendanceRecord(
    user: AuthenticatedUser,
    recordId: string | number,
  ): Promise<void> {
    const id = parsePositiveId(recordId);
    const record = await this.prisma.attendanceRecord.findUnique({
      where: { id },
      select: { sessionId: true },
    });
    if (!record) {
      throw new NotFoundException({
        code: CourseScopeErrorCode.RECORD_NOT_FOUND,
        message: 'Attendance record was not found',
      });
    }
    await this.assertCanManageSession(user, record.sessionId);
  }
}
