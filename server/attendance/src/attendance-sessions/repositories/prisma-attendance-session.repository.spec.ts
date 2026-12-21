import { PrismaService } from '../../common/database/prisma.service';
import { PrismaAttendanceSessionRepository } from './prisma-attendance-session.repository';

describe('PrismaAttendanceSessionRepository.delete', () => {
  it('deletes webhook deliveries and the session in one transaction', async () => {
    const transaction = {
      webhookDelivery: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
      attendanceSession: { delete: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(transaction)),
    };
    const repository = new PrismaAttendanceSessionRepository(
      prisma as unknown as PrismaService,
    );

    await repository.delete(12);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(transaction.webhookDelivery.deleteMany).toHaveBeenCalledWith({
      where: { sessionId: 12 },
    });
    expect(transaction.attendanceSession.delete).toHaveBeenCalledWith({
      where: { id: 12 },
    });
    expect(
      transaction.webhookDelivery.deleteMany.mock.invocationCallOrder[0],
    ).toBeLessThan(
      transaction.attendanceSession.delete.mock.invocationCallOrder[0],
    );
  });
});

describe('PrismaAttendanceSessionRepository list metadata', () => {
  it('includes course and section labels for dashboard session cards', async () => {
    const session = {
      id: 12,
      title: 'Điểm danh buổi học',
      participantCriteria: null,
      latitude: 11.95,
      longitude: 108.44,
      radius: 50,
      gpsAccuracyThreshold: 25,
      lecturerValidationRadius: null,
      buildingId: 3,
      roomId: 8,
      timetableSlotId: 4,
      courseSectionId: 19,
      locationSource: 'BUILDING_REGISTRY',
      bleVerificationMode: 'OPTIONAL',
      bleRssiThreshold: -75,
      building: { id: 3, code: 'A3', name: 'Tòa A3' },
      room: { id: 8, code: 'A3.2', name: 'Phòng A3.2', floor: '2' },
      courseSection: {
        id: 19,
        code: 'CT1101-A1',
        course: { code: 'CT1101', name: 'Nhập môn CNTT' },
      },
      openAt: new Date('2026-12-20T08:00:00.000Z'),
      closeAt: new Date('2026-12-20T09:00:00.000Z'),
      status: 'open',
      createdBy: 2,
      createdAt: new Date('2026-12-19T08:00:00.000Z'),
      updatedAt: new Date('2026-12-19T08:00:00.000Z'),
    };
    const prisma = {
      attendanceSession: {
        findMany: jest.fn().mockResolvedValue([session]),
      },
    };
    const repository = new PrismaAttendanceSessionRepository(
      prisma as unknown as PrismaService,
    );

    await expect(repository.findAll()).resolves.toEqual([
      expect.objectContaining({
        courseSection: session.courseSection,
        room: session.room,
      }),
    ]);
    expect(prisma.attendanceSession.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          courseSection: expect.objectContaining({
            select: expect.objectContaining({
              id: true,
              code: true,
              course: { select: { code: true, name: true } },
            }),
          }),
        }),
      }),
    );
  });
});

describe('PrismaAttendanceSessionRepository.createWithRecords', () => {
  it('records attendee assignment events instead of one session-created event per student', async () => {
    const createdSession = {
      id: 21,
      title: 'Buổi học',
      participantCriteria: null,
      latitude: 11.95,
      longitude: 108.44,
      radius: 50,
      gpsAccuracyThreshold: null,
      lecturerValidationRadius: null,
      buildingId: null,
      roomId: null,
      timetableSlotId: null,
      courseSectionId: 19,
      locationSource: 'MANUAL',
      bleVerificationMode: 'OPTIONAL',
      bleRssiThreshold: -75,
      building: null,
      room: null,
      courseSection: null,
      openAt: new Date('2026-12-20T08:00:00.000Z'),
      closeAt: new Date('2026-12-20T09:00:00.000Z'),
      status: 'pending',
      createdBy: 2,
      createdAt: new Date('2026-12-19T08:00:00.000Z'),
      updatedAt: new Date('2026-12-19T08:00:00.000Z'),
    };
    const transaction = {
      attendanceSession: {
        create: jest.fn().mockResolvedValue(createdSession),
      },
      attendanceRecord: { createMany: jest.fn().mockResolvedValue({ count: 2 }) },
      attendanceHistoryEvent: {
        createMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn(
        (callback: (tx: typeof transaction) => unknown) => callback(transaction),
      ),
    };
    const repository = new PrismaAttendanceSessionRepository(
      prisma as unknown as PrismaService,
    );

    await repository.createWithRecords(
      {
        title: 'Buổi học',
        latitude: 11.95,
        longitude: 108.44,
        radius: 50,
        openAt: new Date('2026-12-20T08:00:00.000Z'),
        closeAt: new Date('2026-12-20T09:00:00.000Z'),
        createdBy: 2,
        courseSectionId: 19,
      },
      [31, 32],
    );

    expect(transaction.attendanceHistoryEvent.createMany).toHaveBeenCalledWith({
      data: [
        {
          sessionId: 21,
          userId: 31,
          actorId: 2,
          eventType: 'SESSION_ASSIGNED',
          status: 'absent',
          reasons: [],
        },
        {
          sessionId: 21,
          userId: 32,
          actorId: 2,
          eventType: 'SESSION_ASSIGNED',
          status: 'absent',
          reasons: [],
        },
      ],
    });
  });
});
