import { AppAttestRegistrationService } from './app-attest-registration.service';

describe('AppAttestRegistrationService', () => {
  const attestation = { verify: jest.fn() };
  const challenge = { consume: jest.fn() };
  const prisma = {
    registeredDevice: {
      createMany: jest.fn(),
      updateMany: jest.fn(),
      findUnique: jest.fn(),
    },
  };
  const redis = { set: jest.fn(), eval: jest.fn() };
  const binding = {
    ensureBinding: jest.fn(),
  };
  const service = new AppAttestRegistrationService(
    attestation as never,
    challenge as never,
    prisma as never,
    redis as never,
    binding as never,
  );
  const request = {
    sessionId: 5,
    deviceId: 'ios-device',
    model: 'iPhone',
    keyId: 'app-attest-key',
    attestationObject: 'attestation-object',
    nonce: 'one-time-nonce',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    attestation.verify.mockResolvedValue({
      isValid: true,
      verdict: 'APP_ATTEST_REGISTERED',
      reasons: [],
      keyId: 'app-attest-key',
      publicKeyPem: 'public-key-pem',
      counter: 0,
    });
    challenge.consume.mockResolvedValue(true);
    binding.ensureBinding.mockResolvedValue({
      allowed: true,
      trustStatus: 'UNVERIFIED',
      databaseRead: false,
    });
    prisma.registeredDevice.createMany.mockResolvedValue({ count: 1 });
    prisma.registeredDevice.updateMany.mockResolvedValue({ count: 1 });
    prisma.registeredDevice.findUnique.mockResolvedValue({
      appAttestCounter: 0n,
      appAttestKeyId: 'app-attest-key',
      appAttestPublicKey: 'public-key-pem',
    });
    redis.set.mockResolvedValue('OK');
    redis.eval.mockResolvedValue(1);
  });

  it('stores the verified key on RegisteredDevice and warms its Redis cache', async () => {
    await expect(service.register(17, request)).resolves.toEqual({
      keyId: 'app-attest-key',
      verdict: 'APP_ATTEST_REGISTERED',
    });

    expect(challenge.consume).toHaveBeenCalledWith(
      17,
      5,
      'ios-device',
      'one-time-nonce',
    );
    expect(prisma.registeredDevice.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          userId: 17,
          deviceId: 'ios-device',
          platform: 'ios',
          appAttestKeyId: 'app-attest-key',
          appAttestPublicKey: 'public-key-pem',
          appAttestCounter: 0n,
        }),
      ],
      skipDuplicates: true,
    });
    expect(redis.set).toHaveBeenCalledWith(
      'attendance:app-attest:17:ios-device',
      JSON.stringify({
        keyId: 'app-attest-key',
        publicKeyPem: 'public-key-pem',
        counter: 0,
      }),
    );
  });

  it('does not replace a different App Attest key already bound to the device', async () => {
    prisma.registeredDevice.createMany.mockResolvedValue({ count: 0 });
    prisma.registeredDevice.updateMany.mockResolvedValue({ count: 0 });
    prisma.registeredDevice.findUnique.mockResolvedValue({
      appAttestKeyId: 'another-key',
      appAttestPublicKey: 'another-public-key',
    });

    await expect(service.register(17, request)).rejects.toMatchObject({
      response: {
        code: 'ATTENDANCE_CHECK_IN_APP_ATTEST_INVALID',
      },
    });
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('persists each assertion counter with an atomic monotonic database update', async () => {
    prisma.registeredDevice.updateMany.mockResolvedValue({ count: 1 });

    await expect(
      service.consumeAssertionCounter(17, 'ios-device', 'app-attest-key', 12),
    ).resolves.toBe(true);

    expect(prisma.registeredDevice.updateMany).toHaveBeenCalledWith({
      where: {
        userId: 17,
        deviceId: 'ios-device',
        isActive: true,
        appAttestKeyId: 'app-attest-key',
        appAttestCounter: { lt: 12n },
      },
      data: { appAttestCounter: 12n },
    });
    expect(redis.eval).toHaveBeenCalledWith(
      expect.any(String),
      ['attendance:app-attest:17:ios-device'],
      ['app-attest-key', '12'],
    );
  });
});
