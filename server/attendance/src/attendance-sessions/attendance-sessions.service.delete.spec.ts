import { ForbiddenException } from '@nestjs/common';
import { AttendanceRecordsService } from '../attendance-record/attendance-records.service';
import { PrismaService } from '../common/database/prisma.service';
import { IJobScheduler } from '../job-scheduler/job-scheduler.interface';
import { RedisService } from '../redis/redis.service';
import { AttendanceSession } from './attendance-session.model';
import { IAttendanceSessionRepository } from './attendance-session.repository';
import { AttendanceSessionsService } from './attendance-sessions.service';

describe('AttendanceSessionsService.delete', () => {
  const session: AttendanceSession = {
    id: 12,
    title: 'Session with evidence',
    latitude: 11.95,
    longitude: 108.44,
    radius: 50,
    openAt: new Date(Date.now() - 60_000),
    closeAt: new Date(Date.now() + 3_600_000),
    status: 'open',
    createdBy: 7,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const repository = {
    findById: jest.fn(),
    delete: jest.fn(),
  };
  const attendanceRecordsService = {
    clearSessionBuffer: jest.fn(),
  };
  const scheduler = {
    cancel: jest.fn(),
  };
  const redisService = {
    del: jest.fn(),
  };
  const prisma = {
    attendanceAttempt: { count: jest.fn().mockResolvedValue(2) },
    attendanceHistoryEvent: { count: jest.fn().mockResolvedValue(3) },
    auditLog: { count: jest.fn().mockResolvedValue(4) },
  };
  let service: AttendanceSessionsService;

  beforeEach(() => {
    jest.clearAllMocks();
    repository.findById.mockResolvedValue(session);
    service = new AttendanceSessionsService(
      repository as unknown as IAttendanceSessionRepository,
      attendanceRecordsService as unknown as AttendanceRecordsService,
      prisma as unknown as PrismaService,
      scheduler as unknown as IJobScheduler,
      {} as never,
      redisService as unknown as RedisService,
    );
  });

  it('allows any organizer to delete a session with evidence', async () => {
    await expect(
      service.delete(12, { userId: 99, role: 'organizer' }),
    ).resolves.toBeUndefined();

    expect(scheduler.cancel).toHaveBeenCalledTimes(2);
    expect(attendanceRecordsService.clearSessionBuffer).toHaveBeenCalledWith(
      12,
    );
    expect(repository.delete).toHaveBeenCalledWith(12);
    expect(prisma.attendanceAttempt.count).not.toHaveBeenCalled();
    expect(prisma.attendanceHistoryEvent.count).not.toHaveBeenCalled();
    expect(prisma.auditLog.count).not.toHaveBeenCalled();
  });

  it('allows an admin to delete another organizer session', async () => {
    await expect(
      service.delete(12, { userId: 99, role: 'admin' }),
    ).resolves.toBeUndefined();
    expect(repository.delete).toHaveBeenCalledWith(12);
  });

  it('rejects users who are not admins or organizers', async () => {
    await expect(
      service.delete(12, { userId: 7, role: 'participant' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.delete).not.toHaveBeenCalled();
  });
});
