import { BadRequestException } from '@nestjs/common';
import { DeviceAttestationChallengeService } from './device-attestation-challenge.service';

describe('DeviceAttestationChallengeService', () => {
  const sessionService = {
    findById: jest.fn(),
  };
  const redis = {
    set: jest.fn(),
    eval: jest.fn(),
  };
  const service = new DeviceAttestationChallengeService(
    sessionService as never,
    redis as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    sessionService.findById.mockResolvedValue({
      status: 'open',
      openAt: new Date(Date.now() - 60_000),
      closeAt: new Date(Date.now() + 60_000),
    });
    redis.set.mockResolvedValue('OK');
    redis.eval.mockResolvedValue(1);
  });

  it('issues a short-lived nonce bound to the user, session, and device', async () => {
    const challenge = await service.issue(12, 34, 'device-1');

    expect(challenge.nonce).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(Date.parse(challenge.expiresAt)).toBeGreaterThan(Date.now());
    expect(redis.set).toHaveBeenCalledWith(
      `attendance:attestation:challenge:${challenge.nonce}`,
      JSON.stringify({ userId: 12, sessionId: 34, deviceId: 'device-1' }),
      { ttlSec: 120, ifNotExists: true },
    );
  });

  it('consumes only the exact binding and delegates atomic single-use semantics to Redis', async () => {
    await expect(
      service.consume(12, 34, 'device-1', 'nonce-1'),
    ).resolves.toBe(true);

    expect(redis.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('DEL', KEYS[1])"),
      ['attendance:attestation:challenge:nonce-1'],
      [JSON.stringify({ userId: 12, sessionId: 34, deviceId: 'device-1' })],
    );

    redis.eval.mockResolvedValueOnce(0);
    await expect(
      service.consume(12, 34, 'different-device', 'nonce-1'),
    ).resolves.toBe(false);
  });

  it('does not issue a challenge outside an open session window', async () => {
    sessionService.findById.mockResolvedValue({
      status: 'closed',
      openAt: new Date(Date.now() - 120_000),
      closeAt: new Date(Date.now() - 60_000),
    });

    await expect(service.issue(12, 34, 'device-1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(redis.set).not.toHaveBeenCalled();
  });
});
