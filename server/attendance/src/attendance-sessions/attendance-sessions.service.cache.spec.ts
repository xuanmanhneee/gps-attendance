import { AttendanceSessionsService } from './attendance-sessions.service';

describe('AttendanceSessionsService Redis cache', () => {
  const session = {
    id: 14,
    title: 'Cached session',
    latitude: 11.95,
    longitude: 108.44,
    radius: 40,
    openAt: new Date(Date.now() - 60_000),
    closeAt: new Date(Date.now() + 600_000),
    status: 'pending' as const,
    createdBy: 7,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const repository = { findById: jest.fn().mockResolvedValue(session) };
  const prisma = {
    registeredDevice: { findMany: jest.fn().mockResolvedValue([]) },
    lecturerLocationVerification: { findFirst: jest.fn().mockResolvedValue(null) },
    courseSection: { findUnique: jest.fn().mockResolvedValue(null) },
  };
  const redis = {
    get: jest.fn(),
    set: jest.fn().mockResolvedValue('OK'),
    eval: jest.fn().mockResolvedValue(1),
    incr: jest.fn().mockResolvedValue(1),
    ttl: jest.fn().mockResolvedValue(3600),
    setMany: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(1),
  };
  const scheduler = {
    schedule: jest.fn(),
    cancel: jest.fn(),
    onJob: jest.fn(),
  };
  const createService = () =>
    new AttendanceSessionsService(
      repository as never,
      {} as never,
      prisma as never,
      scheduler,
      { resolveUserIds: jest.fn().mockImplementation((_criteria, ids) => ids) } as never,
      redis as never,
    );

  beforeEach(() => {
    jest.clearAllMocks();
    repository.findById.mockResolvedValue(session);
    prisma.registeredDevice.findMany.mockResolvedValue([]);
    prisma.lecturerLocationVerification.findFirst.mockResolvedValue(null);
    prisma.courseSection.findUnique.mockResolvedValue(null);
    redis.set.mockResolvedValue('OK');
    redis.setMany.mockResolvedValue(undefined);
  });

  it('serves a cached session and recomputes its time-derived status', async () => {
    redis.get.mockResolvedValue(JSON.stringify(session));

    await expect(createService().findById(session.id)).resolves.toMatchObject({
      id: session.id,
      status: 'open',
      openAt: session.openAt,
      closeAt: session.closeAt,
    });

    expect(repository.findById).not.toHaveBeenCalled();
  });

  it('loads and seeds the session cache on a miss with the session-aware TTL', async () => {
    redis.get.mockResolvedValue(null);

    await createService().findById(session.id);

    expect(repository.findById).toHaveBeenCalledWith(session.id);
    const [contextKey, contextValue, contextOptions] =
      redis.set.mock.calls[0];
    const context = JSON.parse(contextValue);
    expect(contextKey).toBe(`attendance:session:${session.id}:context`);
    expect(context).toMatchObject({
      id: session.id,
      geofence: {
        latitude: session.latitude,
        longitude: session.longitude,
        radius: session.radius,
        calibrated: false,
      },
      dualAnchorEnabled: false,
    });
    expect(contextOptions.ttlSec).toBeGreaterThanOrEqual(3600);
  });

  it('fails closed on a check-in context cache miss without querying PostgreSQL', async () => {
    redis.get.mockResolvedValue(null);

    await expect(
      createService().findCachedByIdForCheckIn(session.id),
    ).rejects.toMatchObject({
      response: { code: 'ATTENDANCE_SESSION_CONTEXT_UNAVAILABLE' },
    });
    expect(repository.findById).not.toHaveBeenCalled();
  });

  it('pre-warms device trust and negative trust-cache entries for the session roster', async () => {
      const rosterSession = { ...session, status: 'pending' as const };
      const createWithRecords = jest.fn().mockResolvedValue(rosterSession);
      const attendanceRecords = {
        initializeBufferForSession: jest.fn().mockResolvedValue(undefined),
      };
      const service = new AttendanceSessionsService(
        { createWithRecords } as never,
        attendanceRecords as never,
        prisma as never,
        scheduler as never,
        {
          resolveUserIds: jest.fn().mockImplementation((_criteria, ids) => ids),
        } as never,
        redis as never,
      );
      jest.spyOn(service as any, 'resolveSessionContext').mockResolvedValue({
        latitude: rosterSession.latitude,
        longitude: rosterSession.longitude,
        radius: rosterSession.radius,
        gpsAccuracyThreshold: null,
        lecturerValidationRadius: null,
        buildingId: null,
        roomId: null,
        timetableSlotId: null,
        courseSectionId: null,
        locationSource: 'MANUAL',
        userIds: [81, 82],
      });
      prisma.registeredDevice.findMany.mockResolvedValue([
        { userId: 81, deviceId: 'device-81', trustStatus: 'TRUSTED' },
      ]);

      await service.create(
        {
          title: rosterSession.title,
          openAt: rosterSession.openAt.toISOString(),
          closeAt: rosterSession.closeAt.toISOString(),
        } as never,
        rosterSession.createdBy,
        'organizer',
      );

      expect(prisma.registeredDevice.findMany).toHaveBeenCalledWith({
        where: { userId: { in: [81, 82] }, isActive: true },
        select: { userId: true, deviceId: true, trustStatus: true },
      });
      expect(redis.setMany).toHaveBeenCalledWith(
        [
          {
            key: 'attendance:device-trust:81:device-81',
            value: 'TRUSTED',
          },
          { key: 'attendance:device-binding:81', value: 'device-81' },
          { key: 'attendance:device-binding:82', value: 'NONE' },
          { key: 'attendance:device-trust:81:warmed', value: '1' },
          { key: 'attendance:device-trust:82:warmed', value: '1' },
        ],
        7200,
      );
      expect(scheduler.schedule).toHaveBeenCalledWith(
        'attendance-session.prewarm',
        expect.any(Date),
        { sessionId: rosterSession.id },
        `attendance-session:prewarm:${rosterSession.id}`,
      );
  });

  it('serves authorized live-session context only from Redis', async () => {
    redis.get.mockResolvedValue(JSON.stringify(session));
    const service = createService();

    await expect(
      service.findCachedByIdForUser(session.id, {
        userId: session.createdBy,
        role: 'organizer',
      }),
    ).resolves.toMatchObject({ id: session.id });

    expect(repository.findById).not.toHaveBeenCalled();
  });

  it('allows an assigned organizer to access a session created by another lecturer', async () => {
    const assignedSession = {
      ...session,
      courseSectionId: 31,
      createdBy: 8,
    };
    repository.findById.mockResolvedValue(assignedSession);
    redis.get.mockResolvedValue(null);
    prisma.courseSection.findUnique.mockResolvedValue({
      lecturerId: 7,
      lecturers: [{ userId: 22 }],
    });

    await expect(
      createService().findByIdForUser(assignedSession.id, {
        userId: 22,
        role: 'organizer',
      }),
    ).resolves.toMatchObject({ id: assignedSession.id });

    expect(prisma.courseSection.findUnique).toHaveBeenCalledWith({
      where: { id: 31 },
      select: {
        lecturerId: true,
        lecturers: { select: { userId: true } },
      },
    });
  });

  it('denies an organizer who is neither the creator nor assigned to the session section', async () => {
    const assignedSession = {
      ...session,
      courseSectionId: 31,
      createdBy: 8,
    };
    repository.findById.mockResolvedValue(assignedSession);
    redis.get.mockResolvedValue(null);
    prisma.courseSection.findUnique.mockResolvedValue({
      lecturerId: 7,
      lecturers: [{ userId: 9 }],
    });

    await expect(
      createService().findByIdForUser(assignedSession.id, {
        userId: 22,
        role: 'organizer',
      }),
    ).rejects.toThrow('Bạn không có quyền truy cập phiên điểm danh này');
  });

  it('fails closed on a live-session cache miss without querying PostgreSQL', async () => {
    redis.get.mockResolvedValue(null);
    const service = createService();

    await expect(
      service.findCachedByIdForUser(session.id, {
        userId: session.createdBy,
        role: 'organizer',
      }),
    ).rejects.toThrow('Phiên chưa có trong cache');

    expect(repository.findById).not.toHaveBeenCalled();
  });

  it('caches the absence of a lecturer verification to avoid repeated reads', async () => {
    redis.get
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(JSON.stringify(session))
      .mockResolvedValueOnce('-');
    const service = createService();

    await expect(service.findLatestLecturerVerification(session.id)).resolves.toBeNull();
    await expect(service.findLatestLecturerVerification(session.id)).resolves.toBeNull();

    expect(prisma.lecturerLocationVerification.findFirst).toHaveBeenCalledTimes(1);
    expect(redis.set).toHaveBeenCalledWith(
      `attendance:session:${session.id}:lecturer-anchor`,
      '-',
      { ttlSec: expect.any(Number), ifNotExists: true },
    );
  });

  it('returns a cached lecturer verification without querying PostgreSQL', async () => {
    const verifiedAt = new Date();
    redis.get.mockResolvedValue(
      JSON.stringify({
        latitude: 11.95,
        longitude: 108.44,
        accuracy: 5,
        verifiedAt: verifiedAt.toISOString(),
      }),
    );

    await expect(
      createService().findLatestLecturerVerification(session.id),
    ).resolves.toEqual({
      latitude: 11.95,
      longitude: 108.44,
      accuracy: 5,
      verifiedAt,
    });

    expect(prisma.lecturerLocationVerification.findFirst).not.toHaveBeenCalled();
  });
});
