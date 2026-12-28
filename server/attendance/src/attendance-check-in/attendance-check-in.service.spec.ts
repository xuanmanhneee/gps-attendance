import { BadRequestException } from '@nestjs/common';

import { AttendanceCheckInService } from './attendance-check-in.service';

describe('AttendanceCheckInService', () => {
  it('replays a completed idempotent result before revalidating session state', async () => {
    const sessionsService = {
      findCachedByIdForCheckIn: jest.fn(),
    };
    const replayResult = { status: 'VALID' } as const;
    const attemptRepository = {
      findIdempotencyResult: jest.fn().mockResolvedValue(replayResult),
    };
    const service = new AttendanceCheckInService(
      sessionsService as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      attemptRepository as any,
      {} as any,
    );
    const dto = {
      sessionId: 12,
      location: {
        latitude: 11.95,
        longitude: 108.44,
        accuracy: 10,
        timestamp: 1_800_000_000_000,
        isMockLocation: false,
      },
      device: { deviceId: 'device-12', platform: 'android', model: 'Pixel' },
      integrity: { integrityToken: 'test-token' },
    } as const;

    await expect(service.checkIn(dto, 42, 'retry-key')).resolves.toEqual(
      replayResult,
    );

    expect(attemptRepository.findIdempotencyResult).toHaveBeenCalledWith(
      dto.sessionId,
      42,
      'retry-key',
      expect.stringMatching(/^[a-f0-9]{64}$/),
    );
    expect(sessionsService.findCachedByIdForCheckIn).not.toHaveBeenCalled();
  });

  it('rejects stale GPS timestamps before reading attempts or records', async () => {
    const now = Date.now();
    const sessionsService = {
      findCachedByIdForCheckIn: jest.fn().mockResolvedValue({
        id: 1,
        latitude: 11.95,
        longitude: 108.44,
        radius: 50,
        openAt: new Date(now - 60_000),
        closeAt: new Date(now + 60_000),
        status: 'open',
      }),
    };
    const validationService = {
      distanceToCenter: jest.fn(),
      validate: jest.fn(),
    };
    const recordsService = { getBySessionAndUser: jest.fn() };
    const attemptCheck = { evaluate: jest.fn() };
    const service = new AttendanceCheckInService(
      sessionsService as any,
      validationService as any,
      recordsService as any,
      attemptCheck as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    await expect(
      service.checkIn(
        {
          sessionId: 1,
          location: {
            latitude: 11.95,
            longitude: 108.44,
            accuracy: 10,
            timestamp: now - 180_000,
            isMockLocation: false,
          },
          device: { deviceId: 'device-01', platform: 'android', model: 'Pixel' },
          integrity: { integrityToken: null },
        } as any,
        8,
      ),
    ).rejects.toMatchObject({
      response: {
        code: 'ATTENDANCE_CHECK_IN_INVALID_LOCATION_TIMESTAMP',
      },
    });

    expect(attemptCheck.evaluate).not.toHaveBeenCalled();
    expect(recordsService.getBySessionAndUser).not.toHaveBeenCalled();
    expect(validationService.validate).not.toHaveBeenCalled();
  });

  it('rejects check-in when the session is outside its scheduled open/close window', async () => {
    const expiredSession = {
      id: 1,
      title: 'Lập trình Web',
      latitude: 11.95,
      longitude: 108.44,
      radius: 50,
      openAt: new Date(Date.now() - 90_000),
      closeAt: new Date(Date.now() - 10_000),
      status: 'open',
      createdBy: 2,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const sessionsService = {
      findCachedByIdForCheckIn: jest.fn().mockResolvedValue(expiredSession),
    };

    const validationService = {
      distanceToCenter: jest.fn(),
      validate: jest.fn(),
    };

    const recordsService = {
      getBySessionAndUser: jest.fn(),
      markPresent: jest.fn(),
    };

    const attemptCheck = {
      evaluate: jest.fn(),
    };

    const deviceCheck = {
      evaluate: jest.fn(),
    };

    const deviceUsageRepository = {
      isUsed: jest.fn(),
      markUsed: jest.fn(),
    };

    const attemptRepository = {
      completeAttempt: jest.fn(),
      createAttempt: jest.fn(),
      getAttemptCount: jest.fn(),
      resetAttempts: jest.fn(),
    };

    const service = new AttendanceCheckInService(
      sessionsService as any,
      validationService as any,
      recordsService as any,
      attemptCheck as any,
      deviceCheck as any,
      deviceUsageRepository as any,
      attemptRepository as any,
      {} as any,
    );

    const dto = {
      sessionId: 1,
      location: {
        latitude: 11.95,
        longitude: 108.44,
        accuracy: 10,
        timestamp: Date.now(),
        isMockLocation: false,
      },
      device: {
        deviceId: 'device-01',
        platform: 'android',
        model: 'Pixel',
      },
      integrity: {
        integrityToken: 'valid-token',
      },
    } as any;

    await expect(service.checkIn(dto, 8)).rejects.toBeInstanceOf(BadRequestException);
    expect(validationService.distanceToCenter).not.toHaveBeenCalled();
    expect(attemptCheck.evaluate).not.toHaveBeenCalled();
  });
});
