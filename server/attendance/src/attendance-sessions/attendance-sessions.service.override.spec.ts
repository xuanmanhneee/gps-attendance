import { ForbiddenException } from '@nestjs/common';
import { AttendanceRecordsService } from '../attendance-record/attendance-records.service';
import { PrismaService } from '../common/database/prisma.service';
import type { IAttendanceSessionRepository } from './attendance-session.repository';
import { AttendanceSessionsService } from './attendance-sessions.service';

describe('AttendanceSessionsService.overrideRecordStatus', () => {
  const session = {
    id: 14,
    title: 'Session test',
    latitude: 10,
    longitude: 106,
    radius: 50,
    openAt: new Date('2026-12-10T09:00:00.000Z'),
    closeAt: new Date('2026-12-10T10:00:00.000Z'),
    status: 'closed' as const,
    createdBy: 7,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const createService = (
    attendanceRecordsService: Pick<AttendanceRecordsService, 'overrideStatus'>,
  ) => {
    const repository = {
      findById: jest.fn().mockResolvedValue(session),
    } as unknown as IAttendanceSessionRepository;
    const service = new AttendanceSessionsService(
      repository,
      attendanceRecordsService as AttendanceRecordsService,
      {} as PrismaService,
      {} as never,
      {} as never,
    );
    return { service, repository };
  };

  it('allows the session owner and passes actor, status and reason to the record service', async () => {
    const records = { overrideStatus: jest.fn().mockResolvedValue(undefined) };
    const { service } = createService(records);

    await service.overrideRecordStatus(
      14,
      9,
      'late',
      'Arrived after class started',
      { userId: 7, role: 'organizer' },
    );

    expect(records.overrideStatus).toHaveBeenCalledWith(
      14,
      9,
      'late',
      7,
      'Arrived after class started',
    );
  });

  it('allows an admin to update another organizer session', async () => {
    const records = { overrideStatus: jest.fn().mockResolvedValue(undefined) };
    const { service } = createService(records);

    await service.overrideRecordStatus(
      14,
      9,
      'excused',
      'Approved medical absence',
      { userId: 99, role: 'admin' },
    );

    expect(records.overrideStatus).toHaveBeenCalled();
  });

  it('rejects a non-owner organizer', async () => {
    const records = { overrideStatus: jest.fn() };
    const { service } = createService(records);

    await expect(
      service.overrideRecordStatus(
        14,
        9,
        'present',
        'Attendance confirmed',
        { userId: 8, role: 'organizer' },
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(records.overrideStatus).not.toHaveBeenCalled();
  });

  it('rejects reasons that are shorter after trimming', async () => {
    const records = { overrideStatus: jest.fn() };
    const { service } = createService(records);

    await expect(
      service.overrideRecordStatus(
        14,
        9,
        'absent',
        '   123 ',
        { userId: 7, role: 'organizer' },
      ),
    ).rejects.toThrow('Lý do cập nhật trạng thái phải dài từ 5 đến 500 ký tự.');
  });
});
