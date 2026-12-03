import { DynamicQrService } from './dynamic-qr.service';

describe('DynamicQrService', () => {
  const service = new DynamicQrService();
  const previousSecret = process.env.ATTENDANCE_QR_SECRET;

  beforeAll(() => {
    process.env.ATTENDANCE_QR_SECRET =
      'test-only-attendance-qr-signing-secret';
  });

  afterAll(() => {
    if (previousSecret === undefined) {
      delete process.env.ATTENDANCE_QR_SECRET;
    } else {
      process.env.ATTENDANCE_QR_SECRET = previousSecret;
    }
  });

  it('issues a signed token valid for 30 seconds from its issue time', () => {
    const now = 1_800_000_014_000;
    const result = service.issue(42, now);

    expect(result.expiresAt).toBe(
      new Date((Math.floor(now / 1_000) + 30) * 1_000).toISOString(),
    );
    expect(service.verify(result.token, 42, now)).toBe(true);
    expect(service.verify(result.token, 43, now)).toBe(false);
    expect(service.verify(result.token, 42, now + 15_000)).toBe(true);
    expect(service.verify(result.token, 42, now + 29_999)).toBe(true);
    expect(service.verify(result.token, 42, now + 30_000)).toBe(false);
  });

  it('rejects modified or malformed tokens', () => {
    const { token } = service.issue(42, 1_800_000_007_000);
    const [header, payload, signature] = token.split('.');

    expect(service.verify(`${header}.${payload}.${signature}x`, 42, 1_800_000_007_000)).toBe(false);
    expect(service.verify('not-a-jwt', 42, 1_800_000_007_000)).toBe(false);
  });
});
