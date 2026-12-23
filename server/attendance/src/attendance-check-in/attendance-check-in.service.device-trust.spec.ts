import { AttendanceCheckInService } from './attendance-check-in.service';
import { EXPO_GO_DEMO_ATTESTATION_TOKEN } from '@gps-attendance/shared';

const openSession = {
  id: 3,
  title: 'Device trust test',
  latitude: 11.95,
  longitude: 108.44,
  radius: 40,
  openAt: new Date(Date.now() - 60_000),
  closeAt: new Date(Date.now() + 600_000),
  status: 'open',
  createdBy: 7,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const request = {
  sessionId: 3,
  location: {
    latitude: 11.95,
    longitude: 108.44,
    accuracy: 8,
    timestamp: Date.now(),
    isMockLocation: false,
  },
  device: { deviceId: 'install-1', platform: 'android', model: 'Pixel' },
  integrity: { integrityToken: null, nonce: 'one-time-nonce' },
};

describe('AttendanceCheckInService device trust', () => {
  const sessions = {
    findCachedByIdForCheckIn: jest.fn().mockResolvedValue(openSession),
    findLatestLecturerVerification: jest.fn().mockResolvedValue(null),
    recordCheckInDatabaseRead: jest.fn().mockResolvedValue(undefined),
  };
  const validation = {
    distanceToCenter: jest.fn().mockReturnValue(0),
    validate: jest
      .fn()
      .mockReturnValue({ status: 'VALID', reasons: [], distance: 0 }),
  };
  const records = {
    getBufferedBySessionAndUser: jest
      .fn()
      .mockResolvedValue({ status: 'absent' }),
    markPresent: jest.fn().mockResolvedValue(undefined),
  };
  const attemptCheck = {
    evaluate: jest.fn().mockResolvedValue({
      attemptId: 'attempt-10',
      isTooMany: false,
    }),
  };
  const deviceCheck = {
    evaluate: jest.fn().mockResolvedValue({ isDuplicate: false }),
  };
  const deviceUsage = { markUsed: jest.fn().mockResolvedValue(undefined) };
  const attemptRepository = {
    completeAttempt: jest.fn().mockResolvedValue(undefined),
    setAttestationResult: jest.fn().mockResolvedValue(undefined),
    getDeviceTrustStatus: jest.fn().mockResolvedValue('UNVERIFIED'),
  };
  const attestation = {
    verify: jest.fn().mockResolvedValue({
      isValid: false,
      verdict: 'TOKEN_MISSING',
      reasons: ['TOKEN_MISSING'],
    }),
    isAuthorizedLoadTestToken: jest.fn().mockReturnValue(false),
  };
  const challengeService = {
    consume: jest.fn().mockResolvedValue(true),
  };
  const trustedException = {
    id: 55,
    trustedExceptionSessionId: 3,
    trustedExceptionExpiresAt: new Date(Date.now() + 300_000),
    trustedExceptionReason: 'Provider unavailable for this device',
    trustedExceptionUsedAt: null,
    trustedPermanentlyAt: null,
  };
  const exceptionUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
  const exceptionAuditCreate = jest.fn().mockResolvedValue({});
  const prisma = {
    registeredDevice: { findUnique: jest.fn() },
    $transaction: jest.fn((callback) =>
      callback({
        registeredDevice: { updateMany: exceptionUpdateMany },
        auditLog: { create: exceptionAuditCreate },
      }),
    ),
  };
  const redis = {
    pipelineRead: jest.fn(),
  };
  const dynamicQr = {
    verify: jest.fn().mockReturnValue(false),
  };
  const deviceBinding = {
    ensureBinding: jest.fn().mockResolvedValue({
      allowed: true,
      trustStatus: 'UNVERIFIED',
      databaseRead: false,
    }),
  };

  const makeService = (withRedis = false, withQr = false) =>
    new AttendanceCheckInService(
      sessions as never,
      validation as never,
      records as never,
      attemptCheck as never,
      deviceCheck as never,
      deviceUsage as never,
      attemptRepository as never,
      prisma as never,
      attestation as never,
      undefined,
      undefined,
      challengeService as never,
      withRedis ? (redis as never) : undefined,
      withQr ? (dynamicQr as never) : undefined,
      undefined,
      undefined,
      deviceBinding as never,
    );

  beforeEach(() => {
    jest.clearAllMocks();
    sessions.findCachedByIdForCheckIn.mockResolvedValue(openSession);
    sessions.findLatestLecturerVerification.mockResolvedValue(null);
    records.getBufferedBySessionAndUser.mockResolvedValue({ status: 'absent' });
    attemptCheck.evaluate.mockResolvedValue({
      attemptId: 'attempt-10',
      isTooMany: false,
    });
    deviceCheck.evaluate.mockResolvedValue({ isDuplicate: false });
    validation.validate.mockReturnValue({
      status: 'VALID',
      reasons: [],
      distance: 0,
    });
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('UNVERIFIED');
    attestation.verify.mockResolvedValue({
      isValid: false,
      verdict: 'TOKEN_MISSING',
      reasons: ['TOKEN_MISSING'],
    });
    attestation.isAuthorizedLoadTestToken.mockReturnValue(false);
    challengeService.consume.mockResolvedValue(true);
    prisma.registeredDevice.findUnique.mockResolvedValue(null);
    prisma.$transaction.mockImplementation((callback) =>
      callback({
        registeredDevice: { updateMany: exceptionUpdateMany },
        auditLog: { create: exceptionAuditCreate },
      }),
    );
    exceptionUpdateMany.mockResolvedValue({ count: 1 });
    exceptionAuditCreate.mockResolvedValue({});
    dynamicQr.verify.mockReturnValue(false);
    deviceBinding.ensureBinding.mockResolvedValue({
      allowed: true,
      trustStatus: 'UNVERIFIED',
      databaseRead: false,
    });
    redis.pipelineRead.mockResolvedValue([
      JSON.stringify(openSession),
      '-',
      'TRUSTED',
      '1',
      'install-1',
    ]);
  });

  it('preloads session, anchor and device trust reads in one Redis pipeline', async () => {
    await makeService(true).checkIn(request as never, 31);

    expect(redis.pipelineRead).toHaveBeenCalledTimes(1);
    expect(redis.pipelineRead).toHaveBeenCalledWith([
      { type: 'get', key: 'attendance:session:3:context' },
      { type: 'get', key: 'attendance:session:3:lecturer-anchor' },
      { type: 'get', key: 'attendance:device-trust:31:install-1' },
      { type: 'get', key: 'attendance:device-trust:31:warmed' },
      { type: 'get', key: 'attendance:device-binding:31' },
    ]);
    expect(sessions.findCachedByIdForCheckIn).toHaveBeenCalledWith(
      3,
      JSON.stringify(openSession),
    );
    expect(attemptRepository.getDeviceTrustStatus).toHaveBeenCalledWith(
      31,
      'install-1',
      expect.any(Function),
      { status: 'TRUSTED', rosterWarmed: true },
    );
    expect(sessions.findLatestLecturerVerification).toHaveBeenCalledWith(3, {
      raw: '-',
    });
  });

  it('rejects a device binding conflict before attestation or attendance writes', async () => {
    deviceBinding.ensureBinding.mockResolvedValue({
      allowed: false,
      reason: 'DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT',
      databaseRead: true,
    });

    await expect(makeService().checkIn(request as never, 31)).resolves.toEqual({
      status: 'REJECTED',
      reasons: ['DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT'],
    });

    expect(attemptRepository.completeAttempt).toHaveBeenCalledWith(
      'attempt-10',
      'REJECTED',
      ['DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT'],
    );
    expect(attestation.verify).not.toHaveBeenCalled();
    expect(records.markPresent).not.toHaveBeenCalled();
  });

  it('queues platform attestation evidence for an unverified device', async () => {
    const result = await makeService().checkIn(request as never, 31);

    expect(result).toEqual({
      status: 'REVIEW',
      reasons: ['DEVICE_ATTESTATION_FAILED', 'DEVICE_UNVERIFIED'],
    });
    expect(attemptRepository.setAttestationResult).toHaveBeenCalledWith(
      'attempt-10',
      {
        provider: 'PLAY_INTEGRITY',
        verdict: 'TOKEN_MISSING',
        reasons: ['TOKEN_MISSING'],
      },
    );
    expect(attemptRepository.completeAttempt).toHaveBeenCalledWith(
      'attempt-10',
      'REVIEW',
      ['DEVICE_ATTESTATION_FAILED', 'DEVICE_UNVERIFIED'],
    );
    expect(records.markPresent).toHaveBeenCalledWith(
      expect.objectContaining({
        validationStatus: 'REVIEW',
        reasons: ['DEVICE_ATTESTATION_FAILED', 'DEVICE_UNVERIFIED'],
      }),
    );
    expect(challengeService.consume).not.toHaveBeenCalled();
  });

  it('accepts the authorized fixed load-test attestation for an unverified device', async () => {
    attestation.isAuthorizedLoadTestToken.mockReturnValue(true);
    attestation.verify.mockResolvedValue({
      isValid: true,
      verdict: 'LOAD_TEST_VERIFIED',
      reasons: [],
    });

    const result = await makeService().checkIn(
      {
        ...request,
        integrity: {
          integrityToken: 'gps-attendance-loadtest-attestation',
        },
      } as never,
      31,
    );

    expect(result).toEqual({ status: 'VALID' });
    expect(records.markPresent).toHaveBeenCalledWith(
      expect.objectContaining({ validationStatus: 'VALID' }),
    );
  });

  it('skips trusted-exception database fallback for authorized load-test tokens', async () => {
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
    attestation.isAuthorizedLoadTestToken.mockReturnValue(true);
    attestation.verify.mockResolvedValue({
      isValid: true,
      verdict: 'LOAD_TEST_VERIFIED',
      reasons: [],
    });

    const result = await makeService().checkIn(
      {
        ...request,
        integrity: {
          integrityToken: 'gps-attendance-loadtest-attestation',
        },
      } as never,
      31,
    );

    expect(result).toEqual({ status: 'VALID' });
    expect(prisma.registeredDevice.findUnique).not.toHaveBeenCalled();
    expect(sessions.recordCheckInDatabaseRead).not.toHaveBeenCalled();
  });

  it('does not consume the nonce when platform attestation is invalid', async () => {
    await makeService().checkIn(request as never, 31);

    expect(challengeService.consume).not.toHaveBeenCalled();
  });

  it('allows an approved permanently trusted device only with valid attestation', async () => {
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
    prisma.registeredDevice.findUnique.mockResolvedValue({
      ...trustedException,
      trustedExceptionSessionId: null,
      trustedExceptionExpiresAt: null,
      trustedExceptionReason: null,
      trustedPermanentlyAt: new Date(),
    });
    attestation.verify.mockResolvedValue({
      isValid: true,
      verdict: 'PLAY_INTEGRITY_VERIFIED',
      reasons: [],
    });

    await expect(makeService().checkIn(request as never, 31)).resolves.toEqual({
      status: 'VALID',
    });

    expect(challengeService.consume).toHaveBeenCalledWith(
      31,
      3,
      'install-1',
      'one-time-nonce',
    );
    expect(exceptionUpdateMany).not.toHaveBeenCalled();
    expect(records.markPresent).toHaveBeenCalledWith(
      expect.objectContaining({
        validationStatus: 'VALID',
        reasons: [],
      }),
    );
  });

  it('allows a permanently trusted device to pass when non-hard-blocked attestation fails', async () => {
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
    prisma.registeredDevice.findUnique.mockResolvedValue({
      ...trustedException,
      trustedExceptionSessionId: null,
      trustedExceptionExpiresAt: null,
      trustedExceptionReason: null,
      trustedPermanentlyAt: new Date(),
    });
    attestation.verify.mockResolvedValue({
      isValid: false,
      verdict: 'REQUEST_DETAILS_INVALID',
      reasons: ['REQUEST_DETAILS_INVALID'],
    });

    await expect(makeService().checkIn(request as never, 31)).resolves.toEqual({
      status: 'VALID',
    });

    expect(challengeService.consume).toHaveBeenCalledWith(
      31,
      3,
      'install-1',
      'one-time-nonce',
    );
    expect(exceptionUpdateMany).not.toHaveBeenCalled();
    expect(attemptRepository.setAttestationResult).toHaveBeenCalledWith(
      'attempt-10',
      {
        provider: 'PLAY_INTEGRITY',
        verdict: 'REQUEST_DETAILS_INVALID',
        reasons: ['REQUEST_DETAILS_INVALID'],
      },
    );
    expect(records.markPresent).toHaveBeenCalledWith(
      expect.objectContaining({
        validationStatus: 'VALID',
        reasons: [
          'DEVICE_ATTESTATION_FAILED',
          'DEVICE_ATTESTATION_WAIVED_BY_ADMIN',
        ],
      }),
    );
  });

  it('still blocks permanently trusted devices on nonce mismatch or replay verdicts', async () => {
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
    prisma.registeredDevice.findUnique.mockResolvedValue({
      ...trustedException,
      trustedExceptionSessionId: null,
      trustedExceptionExpiresAt: null,
      trustedExceptionReason: null,
      trustedPermanentlyAt: new Date(),
    });
    attestation.verify.mockResolvedValue({
      isValid: false,
      verdict: 'ATTESTATION_NONCE_MISMATCH',
      reasons: ['ATTESTATION_NONCE_MISMATCH'],
    });

    await expect(makeService().checkIn(request as never, 31)).resolves.toEqual({
      status: 'REVIEW',
      reasons: ['DEVICE_ATTESTATION_FAILED'],
    });

    expect(exceptionUpdateMany).not.toHaveBeenCalled();
  });

  it('consumes the one-time challenge and records the explicit Expo Go demo verdict', async () => {
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
    prisma.registeredDevice.findUnique.mockResolvedValue(trustedException);
    attestation.verify.mockResolvedValue({
      isValid: false,
      verdict: 'EXPO_GO_DEMO_ATTESTATION_BYPASSED',
      reasons: ['EXPO_GO_DEMO_ATTESTATION_BYPASSED'],
    });
    const demoRequest = {
      ...request,
      integrity: {
        integrityToken: EXPO_GO_DEMO_ATTESTATION_TOKEN,
        nonce: 'one-time-nonce',
      },
    };

    const result = await makeService().checkIn(demoRequest as never, 31);

    expect(challengeService.consume).toHaveBeenCalledWith(
      31,
      3,
      'install-1',
      'one-time-nonce',
    );
    expect(attemptRepository.setAttestationResult).toHaveBeenCalledWith(
      'attempt-10',
      {
        provider: 'PLAY_INTEGRITY',
        verdict: 'EXPO_GO_DEMO_ATTESTATION_BYPASSED',
        reasons: ['EXPO_GO_DEMO_ATTESTATION_BYPASSED'],
      },
    );
    expect(result).toEqual({
      status: 'VALID',
    });
    expect(records.markPresent).toHaveBeenCalledWith(
      expect.objectContaining({
        validationStatus: 'VALID',
        reasons: ['EXPO_GO_DEMO_ATTESTATION_BYPASSED'],
      }),
    );
    expect(exceptionUpdateMany).not.toHaveBeenCalled();
  });

  it('rejects a device explicitly blocked by an administrator', async () => {
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('BLOCKED');

    const result = await makeService().checkIn(request as never, 31);

    expect(result).toEqual({ status: 'REJECTED', reasons: ['DEVICE_BLOCKED'] });
    expect(validation.validate).not.toHaveBeenCalled();
    expect(attemptRepository.completeAttempt).toHaveBeenCalledWith(
      'attempt-10',
      'REJECTED',
      ['DEVICE_BLOCKED'],
    );
  });

  it('uses a valid dynamic QR to upgrade an uncertain indoor check-in', async () => {
    const checkInRequest = {
      ...request,
      integrity: {
        integrityToken: 'google-issued-token',
        nonce: 'one-time-nonce',
      },
      qrToken: 'signed-dynamic-qr',
    };
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
    prisma.registeredDevice.findUnique.mockResolvedValue(trustedException);
    attestation.verify.mockResolvedValue({
      isValid: true,
      verdict: 'PLAY_INTEGRITY_VERIFIED',
      reasons: [],
    });
    dynamicQr.verify.mockReturnValue(true);
    validation.validate.mockReturnValue({
      status: 'REVIEW',
      reasons: ['UNCERTAIN_BOUNDARY'],
      distance: 39,
    });

    await expect(
      makeService(false, true).checkIn(checkInRequest as never, 31),
    ).resolves.toEqual({ status: 'VALID' });
    expect(records.markPresent).toHaveBeenCalledWith(
      expect.objectContaining({
        validationStatus: 'VALID',
        reasons: ['UNCERTAIN_BOUNDARY', 'INDOOR_QR_VERIFIED'],
      }),
    );
  });

  it('does not use a QR token to override rejected GPS evidence', async () => {
    const checkInRequest = {
      ...request,
      integrity: {
        integrityToken: 'google-issued-token',
        nonce: 'one-time-nonce',
      },
      qrToken: 'signed-dynamic-qr',
    };
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
    prisma.registeredDevice.findUnique.mockResolvedValue(trustedException);
    attestation.verify.mockResolvedValue({
      isValid: true,
      verdict: 'PLAY_INTEGRITY_VERIFIED',
      reasons: [],
    });
    dynamicQr.verify.mockReturnValue(true);
    validation.validate.mockReturnValue({
      status: 'REJECTED',
      reasons: ['OUT_OF_RANGE'],
      distance: 90,
    });

    await expect(
      makeService(false, true).checkIn(checkInRequest as never, 31),
    ).resolves.toMatchObject({
      status: 'REJECTED',
      reasons: ['OUT_OF_RANGE'],
    });
    expect(records.markPresent).not.toHaveBeenCalled();
  });

  it('keeps an iOS check-in in review without an App Attest assertion', async () => {
    const iosRequest = {
      ...request,
      device: { ...request.device, platform: 'ios' },
    };

    const result = await makeService().checkIn(iosRequest as never, 31);

    expect(result).toEqual({
      status: 'REVIEW',
      reasons: ['DEVICE_ATTESTATION_FAILED', 'DEVICE_UNVERIFIED'],
    });
    expect(attemptRepository.setAttestationResult).toHaveBeenCalledWith(
      'attempt-10',
      {
        provider: 'APP_ATTEST',
        verdict: 'TOKEN_MISSING',
        reasons: ['TOKEN_MISSING'],
      },
    );
  });

  it('waives a provider attestation failure once for an active session exception', async () => {
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
    prisma.registeredDevice.findUnique.mockResolvedValue(trustedException);

    const result = await makeService().checkIn(request as never, 31);

    expect(result).toEqual({ status: 'VALID' });
    expect(challengeService.consume).toHaveBeenCalledWith(
      31,
      3,
      'install-1',
      'one-time-nonce',
    );
    expect(attemptRepository.completeAttempt).toHaveBeenCalledWith(
      'attempt-10',
      'APPROVED',
      ['DEVICE_ATTESTATION_FAILED', 'DEVICE_ATTESTATION_WAIVED_BY_ADMIN'],
    );
    expect(exceptionUpdateMany).toHaveBeenCalledWith({
      where: {
        id: trustedException.id,
        trustStatus: 'TRUSTED',
        trustedExceptionSessionId: 3,
        trustedExceptionExpiresAt: { gt: expect.any(Date) },
        trustedExceptionUsedAt: null,
      },
      data: {
        trustStatus: 'UNVERIFIED',
        trustedExceptionUsedAt: expect.any(Date),
        trustedPermanentlyAt: null,
      },
    });
    expect(exceptionAuditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'DEVICE_TRUST_EXCEPTION_USED',
        metadata: expect.objectContaining({
          sessionId: 3,
          reason: trustedException.trustedExceptionReason,
          verdict: 'TOKEN_MISSING',
        }),
      }),
    });
    expect(records.markPresent).toHaveBeenCalledWith(
      expect.objectContaining({
        validationStatus: 'VALID',
        reasons: [
          'DEVICE_ATTESTATION_FAILED',
          'DEVICE_ATTESTATION_WAIVED_BY_ADMIN',
        ],
      }),
    );
  });

  it.each(['DEVICE_ROOTED', 'EMULATOR_DETECTED'])(
    'does not waive %s verdicts',
    async (verdict) => {
      attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
      prisma.registeredDevice.findUnique.mockResolvedValue(trustedException);
      attestation.verify.mockResolvedValue({
        isValid: false,
        verdict,
        reasons: [verdict],
      });

      await expect(
        makeService().checkIn(request as never, 31),
      ).resolves.toEqual({
        status: 'REJECTED',
        reasons: ['DEVICE_BLOCKED'],
      });
      expect(exceptionUpdateMany).not.toHaveBeenCalled();
      expect(records.markPresent).not.toHaveBeenCalled();
    },
  );

  it('does not waive a failed challenge or consume the exception', async () => {
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
    prisma.registeredDevice.findUnique.mockResolvedValue(trustedException);
    attestation.verify.mockResolvedValue({
      isValid: true,
      verdict: 'PLAY_INTEGRITY_VERIFIED',
      reasons: [],
    });
    challengeService.consume.mockResolvedValue(false);

    const result = await makeService().checkIn(request as never, 31);

    expect(result).toEqual({
      status: 'REVIEW',
      reasons: ['DEVICE_ATTESTATION_FAILED'],
    });
    expect(challengeService.consume).toHaveBeenCalledWith(
      31,
      3,
      'install-1',
      'one-time-nonce',
    );
    expect(attemptRepository.setAttestationResult).toHaveBeenCalledWith(
      'attempt-10',
      {
        provider: 'PLAY_INTEGRITY',
        verdict: 'ATTESTATION_CHALLENGE_INVALID',
        reasons: ['ATTESTATION_CHALLENGE_INVALID'],
      },
    );
    expect(exceptionUpdateMany).not.toHaveBeenCalled();
  });

  it.each([
    ['wrong session', { trustedExceptionSessionId: 99 }],
    ['expired', { trustedExceptionExpiresAt: new Date(Date.now() - 1_000) }],
    ['already used', { trustedExceptionUsedAt: new Date() }],
  ])('does not treat %s exceptions as eligible', (_label, override) => {
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
    prisma.registeredDevice.findUnique.mockResolvedValue({
      ...trustedException,
      ...override,
    });

    return expect(
      makeService().checkIn(request as never, 31),
    ).resolves.toMatchObject({
      status: 'REVIEW',
      reasons: expect.arrayContaining(['DEVICE_UNVERIFIED']),
    });
  });

  it('does not waive App Attest counter replay', async () => {
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
    prisma.registeredDevice.findUnique.mockResolvedValue(trustedException);
    attestation.verify.mockResolvedValue({
      isValid: false,
      verdict: 'APP_ATTEST_COUNTER_REPLAY',
      reasons: ['APP_ATTEST_COUNTER_REPLAY'],
    });

    await expect(
      makeService().checkIn(
        {
          ...request,
          device: { ...request.device, platform: 'ios' },
        } as never,
        31,
      ),
    ).resolves.toEqual({
      status: 'REVIEW',
      reasons: ['DEVICE_ATTESTATION_FAILED'],
    });
    expect(exceptionUpdateMany).not.toHaveBeenCalled();
  });

  it('does not waive a provider verdict with an attestation nonce mismatch', async () => {
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
    prisma.registeredDevice.findUnique.mockResolvedValue(trustedException);
    attestation.verify.mockResolvedValue({
      isValid: false,
      verdict: 'ATTESTATION_NONCE_MISMATCH',
      reasons: ['ATTESTATION_NONCE_MISMATCH'],
    });

    await expect(makeService().checkIn(request as never, 31)).resolves.toEqual({
      status: 'REVIEW',
      reasons: ['DEVICE_ATTESTATION_FAILED'],
    });
    expect(exceptionUpdateMany).not.toHaveBeenCalled();
  });

  it('does not waive rejected GPS evidence', async () => {
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
    prisma.registeredDevice.findUnique.mockResolvedValue(trustedException);
    validation.validate.mockReturnValue({
      status: 'REJECTED',
      reasons: ['OUT_OF_RANGE'],
      distance: 90,
    });

    await expect(
      makeService().checkIn(request as never, 31),
    ).resolves.toMatchObject({
      status: 'REJECTED',
      reasons: expect.arrayContaining(['OUT_OF_RANGE']),
    });
    expect(exceptionUpdateMany).not.toHaveBeenCalled();
    expect(records.markPresent).not.toHaveBeenCalled();
  });

  it('keeps the check-in in review if another request consumed the exception first', async () => {
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
    prisma.registeredDevice.findUnique.mockResolvedValue(trustedException);
    exceptionUpdateMany.mockResolvedValue({ count: 0 });

    await expect(makeService().checkIn(request as never, 31)).resolves.toEqual({
      status: 'REVIEW',
      reasons: ['DEVICE_ATTESTATION_FAILED'],
    });
    expect(exceptionAuditCreate).not.toHaveBeenCalled();
  });

  it('does not mark attendance when exception audit logging fails', async () => {
    attemptRepository.getDeviceTrustStatus.mockResolvedValue('TRUSTED');
    prisma.registeredDevice.findUnique.mockResolvedValue(trustedException);
    exceptionAuditCreate.mockRejectedValue(new Error('audit unavailable'));

    await expect(makeService().checkIn(request as never, 31)).rejects.toThrow(
      'audit unavailable',
    );
    expect(records.markPresent).not.toHaveBeenCalled();
  });
});
