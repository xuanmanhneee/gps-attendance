import { BadRequestException } from '@nestjs/common';
import { AttendanceSessionQueryService } from './attendance-session-query.service';

describe('AttendanceSessionQueryService.getAbsenceStatistics', () => {
  const makeRecord = ({
    sessionId,
    userId,
    cohort,
    openAt,
    startMinute,
    endMinute,
  }: {
    sessionId: number;
    userId: number;
    cohort?: string | null;
    openAt: string;
    startMinute?: number;
    endMinute?: number;
  }) => ({
    sessionId,
    userId,
    user: {
      code: `SV${userId}`,
      fullname: `Sinh viên ${userId}`,
      cohort: cohort ?? null,
    },
    session: {
      id: sessionId,
      title: `Sự kiện ${sessionId}`,
      openAt: new Date(openAt),
      timetableSlot:
        startMinute === undefined || endMinute === undefined
          ? null
          : { startMinute, endMinute },
    },
  });

  it('groups ended absences by timetable period, event, faculty, class, and student', async () => {
    const records = [
      makeRecord({
        sessionId: 12,
        userId: 31,
        cohort: 'CTK47B',
        openAt: '2026-10-10T01:00:00.000Z',
        startMinute: 480,
        endMinute: 525,
      }),
      makeRecord({
        sessionId: 12,
        userId: 32,
        cohort: ' CTK47B ',
        openAt: '2026-10-10T01:00:00.000Z',
        startMinute: 480,
        endMinute: 525,
      }),
      makeRecord({
        sessionId: 13,
        userId: 33,
        openAt: '2026-10-11T03:00:00.000Z',
      }),
    ];
    const findManyAbsences = jest.fn().mockResolvedValue(records);
    const service = new AttendanceSessionQueryService(
      {} as never,
      {} as never,
      {} as never,
      {
        attendanceRecord: { findMany: findManyAbsences },
        attendanceHistoryEvent: {
          findMany: jest.fn().mockResolvedValue([
            { sessionId: 12, userId: 31, note: 'Xin phép trễ' },
          ]),
        },
        attendanceAttempt: {
          findMany: jest.fn().mockResolvedValue([
            { sessionId: 13, userId: 33, reviewNote: 'Lỗi GPS' },
          ]),
        },
      } as never,
    );

    const result = await service.getAbsenceStatistics();

    expect(result).toMatchObject({
      totalAbsences: 3,
      affectedStudentCount: 3,
      affectedSessionCount: 2,
      byPeriod: [
        {
          label: '08:00–08:45',
          startMinute: 480,
          endMinute: 525,
          absenceCount: 2,
        },
        {
          label: 'Không gắn tiết học',
          startMinute: null,
          endMinute: null,
          absenceCount: 1,
        },
      ],
      byEvent: [
        { sessionId: 12, absenceCount: 2 },
        { sessionId: 13, absenceCount: 1 },
      ],
    });
    expect(result.faculties).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          facultyCode: 'CNTT',
          name: 'Khoa Công nghệ Thông tin',
          absenceCount: 2,
          classes: [
            expect.objectContaining({
              cohort: 'CTK47B',
              name: 'CTK47B',
              absenceCount: 2,
              students: expect.arrayContaining([
                expect.objectContaining({
                  userId: 31,
                  absenceCount: 1,
                  events: [expect.objectContaining({ sessionId: 12 })],
                }),
                expect.objectContaining({
                  userId: 32,
                  absenceCount: 1,
                }),
              ]),
            }),
          ],
        }),
        expect.objectContaining({
          facultyCode: null,
          name: 'Chưa phân khoa',
          classes: [
            expect.objectContaining({
              cohort: null,
              name: 'Chưa phân lớp',
              students: [expect.objectContaining({ userId: 33 })],
            }),
          ],
        }),
      ]),
    );
    expect(findManyAbsences).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'absent',
          session: {
            is: expect.objectContaining({
              status: { not: 'cancelled' },
              OR: expect.arrayContaining([
                { status: 'closed' },
                expect.objectContaining({ closeAt: expect.any(Object) }),
              ]),
            }),
          },
        }),
      }),
    );
  });

  it('applies inclusive date bounds to the session start time', async () => {
    const findManyAbsences = jest.fn().mockResolvedValue([]);
    const service = new AttendanceSessionQueryService(
      {} as never,
      {} as never,
      {} as never,
      {
        attendanceRecord: { findMany: findManyAbsences },
      } as never,
    );

    await service.getAbsenceStatistics(
      '2026-10-01T00:00:00.000Z',
      '2026-10-31T23:59:59.999Z',
    );

    expect(findManyAbsences).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          session: {
            is: expect.objectContaining({
              openAt: {
                gte: new Date('2026-10-01T00:00:00.000Z'),
                lte: new Date('2026-10-31T23:59:59.999Z'),
              },
            }),
          },
        }),
      }),
    );
  });

  it('rejects invalid date ranges before querying attendance data', async () => {
    const findManyAbsences = jest.fn();
    const service = new AttendanceSessionQueryService(
      {} as never,
      {} as never,
      {} as never,
      {
        attendanceRecord: { findMany: findManyAbsences },
      } as never,
    );

    await expect(
      service.getAbsenceStatistics(
        '2026-11-01T00:00:00.000Z',
        '2026-10-01T00:00:00.000Z',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(findManyAbsences).not.toHaveBeenCalled();
  });
});
