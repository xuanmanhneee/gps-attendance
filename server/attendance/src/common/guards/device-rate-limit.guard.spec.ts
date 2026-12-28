import { ExecutionContext } from '@nestjs/common';
import { DeviceRateLimitGuard } from './device-rate-limit.guard';
import { DEFAULT_ATTENDANCE_POLICY } from '../policy/policy-loader.service';

describe('DeviceRateLimitGuard', () => {
  const rateLimitService = { allowRequests: jest.fn() };
  const guard = new DeviceRateLimitGuard(rateLimitService as never);
  const originalLoadTestMode = process.env.LOAD_TEST_MODE;
  const contextFor = (request: Record<string, unknown>) =>
    ({
      switchToHttp: () => ({ getRequest: () => request }),
    }) as ExecutionContext;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.LOAD_TEST_MODE;
    rateLimitService.allowRequests.mockResolvedValue([
      { allowed: true },
      { allowed: true },
    ]);
  });

  afterAll(() => {
    if (originalLoadTestMode === undefined) {
      delete process.env.LOAD_TEST_MODE;
    } else {
      process.env.LOAD_TEST_MODE = originalLoadTestMode;
    }
  });

  it('limits authenticated check-ins by user and user-device, not shared IP', async () => {
    await expect(
      guard.canActivate(
        contextFor({
          headers: { 'x-forwarded-for': '192.0.2.1' },
          routeOptions: { url: '/v0/attendance/check-in' },
          body: { device: { deviceId: 'phone-1' } },
          user: { userId: 42, username: 'student', role: 'participant' },
        }),
      ),
    ).resolves.toBe(true);

    expect(rateLimitService.allowRequests).toHaveBeenCalledWith([
      { key: 'user:42:/v0/attendance/check-in', limit: 5, ttlSeconds: 60 },
      {
        key: 'device:42:phone-1:/v0/attendance/check-in',
        limit: 5,
        ttlSeconds: 60,
      },
    ]);
  });

  it('keeps challenge, registration, and check-in limits in separate buckets', async () => {
    const user = {
      userId: 42,
      username: 'student',
      role: 'participant',
    } as const;

    await guard.canActivate(
      contextFor({
        headers: {},
        routeOptions: { url: '/v0/attendance/attestation-challenge' },
        body: { deviceId: 'phone-1' },
        user,
      }),
    );
    await guard.canActivate(
      contextFor({
        headers: {},
        routeOptions: { url: '/v0/attendance/check-in' },
        body: { device: { deviceId: 'phone-1' } },
        user,
      }),
    );

    expect(rateLimitService.allowRequests).toHaveBeenNthCalledWith(1, [
      {
        key: 'user:42:/v0/attendance/attestation-challenge',
        limit: 5,
        ttlSeconds: 60,
      },
      {
        key: 'device:42:phone-1:/v0/attendance/attestation-challenge',
        limit: 5,
        ttlSeconds: 60,
      },
    ]);
    expect(rateLimitService.allowRequests).toHaveBeenNthCalledWith(2, [
      { key: 'user:42:/v0/attendance/check-in', limit: 5, ttlSeconds: 60 },
      {
        key: 'device:42:phone-1:/v0/attendance/check-in',
        limit: 5,
        ttlSeconds: 60,
      },
    ]);
  });

  it('uses the trusted request IP, not a client-supplied forwarded header', async () => {
    await expect(
      guard.canActivate(
        contextFor({
          headers: { 'x-forwarded-for': '192.0.2.1' },
          ip: '198.51.100.24',
          body: { deviceId: 'phone-1' },
        }),
      ),
    ).resolves.toBe(true);

    expect(rateLimitService.allowRequests).toHaveBeenCalledWith([
      { key: 'ip:198.51.100.24', limit: 60, ttlSeconds: 60 },
      { key: 'device:phone-1', limit: 30, ttlSeconds: 60 },
    ]);
  });

  it('rejects a user or device that exceeds its per-minute limit', async () => {
    rateLimitService.allowRequests.mockResolvedValue([
      { allowed: true },
      { allowed: false },
    ]);

    await expect(
      guard.canActivate(
        contextFor({
          headers: {},
          body: { device: { deviceId: 'phone-1' } },
          user: { userId: 42, username: 'student', role: 'participant' },
        }),
      ),
    ).rejects.toMatchObject({ status: 429 });
  });

  it('uses the configured account and device thresholds', async () => {
    const policy = {
      ...DEFAULT_ATTENDANCE_POLICY,
      rateLimits: {
        ...DEFAULT_ATTENDANCE_POLICY.rateLimits,
        authenticated: {
          account: { limit: 9, ttlSeconds: 90 },
          device: { limit: 7, ttlSeconds: 45 },
        },
      },
    };
    const configuredGuard = new DeviceRateLimitGuard(
      rateLimitService as never,
      { policy } as never,
    );

    await configuredGuard.canActivate(
      contextFor({
        headers: {},
        routeOptions: { url: '/v0/attendance/check-in' },
        body: { deviceId: 'phone-1' },
        user: { userId: 42, username: 'student', role: 'participant' },
      }),
    );

    expect(rateLimitService.allowRequests).toHaveBeenCalledWith([
      { key: 'user:42:/v0/attendance/check-in', limit: 9, ttlSeconds: 90 },
      {
        key: 'device:42:phone-1:/v0/attendance/check-in',
        limit: 7,
        ttlSeconds: 45,
      },
    ]);
  });

  it('limits login requests by normalized account+IP, deviceId, and NAT-safe IP ceiling in Redis', async () => {
    rateLimitService.allowRequests.mockResolvedValue([
      { allowed: true },
      { allowed: true },
      { allowed: true },
    ]);

    await expect(
      guard.canActivate(
        contextFor({
          headers: { 'x-device-id': 'phone-99' },
          ip: '198.51.100.24',
          body: { username: '  Student01 ' },
        }),
      ),
    ).resolves.toBe(true);

    expect(rateLimitService.allowRequests).toHaveBeenCalledWith([
      {
        key: 'login:account_ip:student01:198.51.100.24',
        limit: 10,
        ttlSeconds: 60,
      },
      { key: 'device:phone-99', limit: 30, ttlSeconds: 60 },
      { key: 'ip:198.51.100.24', limit: 600, ttlSeconds: 60 },
    ]);
  });
});
