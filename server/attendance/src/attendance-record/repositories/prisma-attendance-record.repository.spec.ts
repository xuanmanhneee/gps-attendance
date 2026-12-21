import { PrismaAttendanceRecordRepository } from './prisma-attendance-record.repository';

describe('PrismaAttendanceRecordRepository.findDetailedHistoryByUser', () => {
  it('includes the latest check-in attempt result and reasons for each session', async () => {
    const prisma = {
      attendanceRecord: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 19,
            sessionId: 4,
            userId: 12,
            status: 'absent',
            deviceId: null,
            checkedInAt: null,
            latitude: null,
            longitude: null,
            accuracy: null,
            distanceMeters: null,
            session: {
              title: 'Lập trình di động',
              openAt: new Date('2026-09-20T01:00:00.000Z'),
              closeAt: new Date('2026-09-20T02:00:00.000Z'),
              radius: { toNumber: () => 70 },
              latitude: { toNumber: () => 10.1 },
              longitude: { toNumber: () => 106.1 },
              building: { id: 3, code: 'A3', name: 'Tòa A3' },
              room: { id: 8, code: 'A3.2', name: 'Phòng A3.2', floor: '2' },
              courseSection: {
                id: 19,
                code: 'CT1101-A1',
                course: { code: 'CT1101', name: 'Nhập môn CNTT' },
              },
            },
          },
        ]),
      },
      attendanceAttempt: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 22,
            sessionId: 4,
            result: 'REJECTED',
            reasons: ['OUT_OF_RANGE', 'LOW_LOCATION_ACCURACY'],
            reviewedAt: null,
            reviewNote: null,
            createdAt: new Date('2026-09-20T01:10:00.000Z'),
          },
          {
            id: 21,
            sessionId: 4,
            result: 'REVIEW',
            reasons: ['LOW_CONFIDENCE_SCORE'],
            reviewedAt: null,
            reviewNote: null,
            createdAt: new Date('2026-09-20T01:05:00.000Z'),
          },
        ]),
      },
    };
    const repository = new PrismaAttendanceRecordRepository(prisma as any);

    const history = await repository.findDetailedHistoryByUser(12);

    expect(prisma.attendanceAttempt.findMany).toHaveBeenCalledWith({
      where: { userId: 12, sessionId: { in: [4] } },
      orderBy: { createdAt: 'desc' },
    });
    expect(history[0]).toMatchObject({
      id: 19,
      sessionTitle: 'Lập trình di động',
      courseSection: {
        id: 19,
        code: 'CT1101-A1',
        course: { code: 'CT1101', name: 'Nhập môn CNTT' },
      },
      location: {
        building: { id: 3, code: 'A3', name: 'Tòa A3' },
        room: { id: 8, code: 'A3.2', name: 'Phòng A3.2', floor: '2' },
      },
      status: 'absent',
      attemptResult: 'REJECTED',
      attemptReasons: ['OUT_OF_RANGE', 'LOW_LOCATION_ACCURACY'],
      attemptReviewNote: null,
    });
  });

  describe('PrismaAttendanceRecordRepository.upsertRecordsAndFinalize', () => {
    it('creates a finalized webhook containing the complete persisted roster', async () => {
      const finalizedRecords = [
        {
          status: 'present',
          checkedInAt: new Date('2026-12-04T10:00:00.000Z'),
          user: { code: 'S1', fullname: 'Student One' },
        },
        {
          status: 'absent',
          checkedInAt: null,
          user: { code: 'S2', fullname: 'Student Two' },
        },
      ];
      const transaction = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        attendanceRecord: {
          findMany: jest.fn().mockResolvedValue(finalizedRecords),
        },
        attendanceSession: {
          findUnique: jest.fn().mockResolvedValue({
            status: 'closed',
            finalizedAt: null,
            externalId: 'CLASS-1',
            integrationClientId: 7,
          }),
          update: jest.fn().mockResolvedValue(undefined),
        },
        webhookDelivery: {
          create: jest.fn().mockResolvedValue(undefined),
        },
      };
      const prisma = {
        $transaction: jest.fn(
          async (callback: (tx: typeof transaction) => Promise<void>) =>
            callback(transaction),
        ),
      };
      const repository = new PrismaAttendanceRecordRepository(prisma as any);

      await repository.upsertRecordsAndFinalize(3, [
        {
          sessionId: 3,
          userId: 2,
          status: 'present',
          deviceId: 'device-2',
          checkedInAt: new Date('2026-12-04T10:00:00.000Z'),
          latitude: 10,
          longitude: 106,
          accuracy: 10,
          distanceMeters: 8,
          updateBy: 2,
        },
      ]);

      expect(transaction.$executeRaw).toHaveBeenCalledTimes(1);
      expect(transaction.webhookDelivery.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            eventType: 'session.finalized',
            integrationClientId: 7,
            sessionId: 3,
            payload: expect.objectContaining({
              data: expect.objectContaining({
                externalId: 'CLASS-1',
                records: [
                  expect.objectContaining({ code: 'S1', status: 'present' }),
                  expect.objectContaining({ code: 'S2', status: 'absent' }),
                ],
              }),
            }),
          }),
        }),
      );
    });

    it('writes sorted rows in bounded multi-row upsert batches', async () => {
      const transaction = {
        $executeRaw: jest.fn().mockResolvedValue(500),
        attendanceRecord: {
          findMany: jest.fn(),
        },
        attendanceSession: {
          findUnique: jest.fn().mockResolvedValue({
            status: 'closed',
            finalizedAt: null,
            externalId: null,
            integrationClientId: null,
          }),
          update: jest.fn().mockResolvedValue(undefined),
        },
        webhookDelivery: {
          create: jest.fn(),
        },
      };
      const prisma = {
        $transaction: jest.fn(
          async (callback: (tx: typeof transaction) => Promise<void>) =>
            callback(transaction),
        ),
      };
      const repository = new PrismaAttendanceRecordRepository(prisma as any);
      const records = Array.from({ length: 501 }, (_, index) => ({
        sessionId: 3,
        userId: 501 - index,
        status: 'absent' as const,
        deviceId: null,
        checkedInAt: null,
        latitude: null,
        longitude: null,
        accuracy: null,
        distanceMeters: null,
        updateBy: null,
      }));

      await repository.upsertRecordsAndFinalize(3, records);

      expect(transaction.$executeRaw).toHaveBeenCalledTimes(2);
      const firstBatch = transaction.$executeRaw.mock.calls[0][0];
      const secondBatch = transaction.$executeRaw.mock.calls[1][0];
      expect(firstBatch.values).toHaveLength(500 * 10);
      expect(firstBatch.values.slice(0, 2)).toEqual([3, 1]);
      expect(firstBatch.values.slice(-10, -8)).toEqual([3, 500]);
      expect(secondBatch.values).toHaveLength(10);
      expect(secondBatch.values.slice(0, 2)).toEqual([3, 501]);
      expect(transaction.attendanceSession.update).toHaveBeenCalledTimes(1);
    });
  });

  describe('PrismaAttendanceRecordRepository status overrides', () => {
    it('updates a persisted record and writes audit/history in the same transaction', async () => {
      const current = {
        id: 21,
        sessionId: 3,
        userId: 9,
        status: 'absent',
        deviceId: null,
        checkedInAt: null,
        latitude: null,
        longitude: null,
        accuracy: null,
        distanceMeters: null,
        updatedBy: null,
        updatedAt: new Date('2026-12-01T00:00:00.000Z'),
      };
      const updated = {
        ...current,
        status: 'excused',
        updatedBy: 4,
        updatedAt: new Date('2026-12-02T00:00:00.000Z'),
      };
      const transaction = {
        attendanceRecord: {
          findUnique: jest.fn().mockResolvedValue(current),
          update: jest.fn().mockResolvedValue(updated),
        },
        auditLog: { create: jest.fn().mockResolvedValue(undefined) },
        attendanceHistoryEvent: {
          create: jest.fn().mockResolvedValue(undefined),
        },
      };
      const prisma = {
        $transaction: jest.fn(
          async (callback: (tx: typeof transaction) => Promise<unknown>) =>
            callback(transaction),
        ),
      };
      const repository = new PrismaAttendanceRecordRepository(prisma as any);

      await expect(
        repository.overridePersistedStatus({
          sessionId: 3,
          userId: 9,
          status: 'excused',
          actorId: 4,
          reason: 'Medical excuse',
        }),
      ).resolves.toMatchObject({
        sessionId: 3,
        userId: 9,
        status: 'excused',
        updateBy: 4,
      });

      expect(transaction.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          actorUserId: 4,
          action: 'ATTENDANCE_STATUS_OVERRIDDEN',
          entityType: 'AttendanceRecord',
          entityId: '3:9',
          metadata: {
            oldValue: { status: 'absent' },
            newValue: { status: 'excused', updatedBy: 4 },
            reason: 'Medical excuse',
          },
        }),
      });
      expect(transaction.attendanceHistoryEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          sessionId: 3,
          userId: 9,
          actorId: 4,
          eventType: 'RECORD_UPDATED',
          status: 'excused',
          note: 'Medical excuse',
        }),
      });
    });
  });
});
