import { BadRequestException, ConflictException } from '@nestjs/common';
import { AttendanceSessionsService } from './attendance-sessions.service';

describe('AttendanceSessionsService.update', () => {
  const session = {
    id: 8,
    title: 'Systems',
    latitude: 11.95,
    longitude: 108.44,
    radius: 40,
    openAt: new Date(Date.now() - 60_000),
    closeAt: new Date(Date.now() + 10 * 60_000),
    status: 'pending' as const,
    locationSource: 'BUILDING_REGISTRY' as const,
    createdBy: 21,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const repository = {
    findById: jest.fn(),
    update: jest.fn(),
  };
  const scheduler = {
    schedule: jest.fn().mockResolvedValue(undefined),
  };

  const service = new AttendanceSessionsService(
    repository as never,
    {} as never,
    {} as never,
    scheduler as never,
    {} as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    repository.findById.mockResolvedValue(session);
    repository.update.mockImplementation(async (_id, data) => ({
      ...session,
      ...data,
      updatedAt: new Date(),
    }));
    scheduler.schedule.mockResolvedValue(undefined);
  });

  it('allows an open session to change only closeAt and reschedules flush', async () => {
    const closeAt = new Date(Date.now() + 20 * 60_000).toISOString();

    await service.update(
      session.id,
      { closeAt },
      { userId: session.createdBy, role: 'organizer' },
    );

    expect(repository.update).toHaveBeenCalledWith(session.id, {
      closeAt: new Date(closeAt),
    });
    expect(scheduler.schedule).toHaveBeenCalledTimes(1);
  });

  it('rejects sensitive-field updates while the session is open', async () => {
    await expect(
      service.update(
        session.id,
        { title: 'Changed' },
        { userId: session.createdBy, role: 'organizer' },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(repository.update).not.toHaveBeenCalled();
  });

  it('keeps Registry-sourced coordinates immutable before the session opens', async () => {
    repository.findById.mockResolvedValue({
      ...session,
      openAt: new Date(Date.now() + 60_000),
      closeAt: new Date(Date.now() + 10 * 60_000),
    });

    await expect(
      service.update(
        session.id,
        { latitude: 12 },
        { userId: session.createdBy, role: 'organizer' },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(repository.update).not.toHaveBeenCalled();
  });

  it('does not allow changing the attendance roster after session creation', async () => {
    repository.findById.mockResolvedValue({
      ...session,
      openAt: new Date(Date.now() + 60_000),
      closeAt: new Date(Date.now() + 10 * 60_000),
    });

    await expect(
      service.update(
        session.id,
        { courseSectionId: 99 },
        { userId: session.createdBy, role: 'organizer' },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
