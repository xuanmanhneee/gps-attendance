import { createHash } from 'node:crypto';

import { serializeCheckInIntegrityInput } from '@gps-attendance/shared';

import { createIntegrityVerifier } from '../../src/integrity/integrity.module';
import { MockIntegrityVerifier } from '../../src/integrity/mock-integrity.verifier';
import { OffIntegrityVerifier } from '../../src/integrity/off-integrity.verifier';
import { PlayIntegrityVerifier } from '../../src/integrity/play-integrity.verifier';
import { ChallengeService } from '../../src/attendance-check-in/signals/challenge.service';
import { CheckInSignalsService } from '../../src/attendance-check-in/signals/check-in-signals.service';
import { DeviceHistoryService } from '../../src/attendance-check-in/signals/device-history.service';

/** Redis giả trong bộ nhớ, đủ cho các thao tác challenge và lịch sử thiết bị. */
class FakeRedis {
  readonly store = new Map<string, { value: string; ttl: number }>();

  get(key: string) {
    return Promise.resolve(this.store.get(key)?.value ?? null);
  }

  getdel(key: string) {
    const value = this.store.get(key)?.value ?? null;
    this.store.delete(key);
    return Promise.resolve(value);
  }

  set(
    key: string,
    value: string,
    options?: { ttlSec?: number; ifNotExists?: boolean },
  ) {
    if (options?.ifNotExists && this.store.has(key)) {
      return Promise.resolve(null);
    }
    this.store.set(key, { value, ttl: options?.ttlSec ?? 0 });
    return Promise.resolve('OK');
  }

  expire(key: string, ttl: number) {
    const entry = this.store.get(key);
    if (entry) entry.ttl = ttl;
    return Promise.resolve(entry ? 1 : 0);
  }
}

describe('createIntegrityVerifier', () => {
  const original = { ...process.env };
  afterEach(() => {
    process.env = { ...original };
  });

  it('mặc định tắt xác minh', () => {
    delete process.env.INTEGRITY_MODE;
    expect(createIntegrityVerifier()).toBeInstanceOf(OffIntegrityVerifier);
  });

  it('mock dùng được ở dev/test', () => {
    process.env.INTEGRITY_MODE = 'mock';
    process.env.NODE_ENV = 'test';
    expect(createIntegrityVerifier()).toBeInstanceOf(MockIntegrityVerifier);
  });

  it('từ chối khởi động với mock ở production (token giả tự tạo được)', () => {
    process.env.INTEGRITY_MODE = 'mock';
    process.env.NODE_ENV = 'production';
    expect(() => createIntegrityVerifier()).toThrow(/production/);
  });

  it('giá trị lạ không được lặng lẽ tắt xác minh', () => {
    process.env.INTEGRITY_MODE = 'safetynet';
    expect(() => createIntegrityVerifier()).toThrow(/không hợp lệ/);
  });

  it('play cần package name', () => {
    process.env.INTEGRITY_MODE = 'play';
    delete process.env.PLAY_INTEGRITY_PACKAGE_NAME;
    expect(() => createIntegrityVerifier()).toThrow(/PLAY_INTEGRITY_PACKAGE_NAME/);
  });

  it('play dùng Play Integrity verifier', () => {
    process.env.INTEGRITY_MODE = 'play';
    process.env.PLAY_INTEGRITY_PACKAGE_NAME = 'com.gpsattendance.mobile';
    expect(createIntegrityVerifier()).toBeInstanceOf(PlayIntegrityVerifier);
  });
});

describe('PlayIntegrityVerifier', () => {
  it('thiết bị không có token -> unavailable, không gọi Google', async () => {
    const verifier = new PlayIntegrityVerifier('com.gpsattendance.mobile');
    await expect(
      verifier.verify({
        token: null,
        nonce: 'n1',
        requestHash: 'h',
        userId: 1,
        sessionId: 1,
      }),
    ).resolves.toBe('unavailable');
  });
});

describe('MockIntegrityVerifier', () => {
  const verifier = new MockIntegrityVerifier();

  it.each([
    ['mock:valid:n1', 'valid'],
    ['mock:invalid:n1', 'invalid'],
    ['mock:valid:khac', 'invalid'],
    ['abc', 'unavailable'],
    [null, 'unavailable'],
  ])('token %s -> %s', async (token, expected) => {
    await expect(
      verifier.verify({
        token,
        nonce: 'n1',
        requestHash: 'h',
        userId: 1,
        sessionId: 1,
      }),
    ).resolves.toBe(expected);
  });
});

describe('CheckInSignalsService', () => {
  const device = {
    deviceId: 'dev-1',
    platform: 'android' as const,
    model: 'x',
  };
  const location = {
    latitude: 11.95,
    longitude: 108.44,
    accuracy: 10,
    timestamp: 1_700_000_000_000,
    isMockLocation: false,
  };

  const build = (verifier: unknown, usedInSession = false) => {
    const redis = new FakeRedis();
    const deviceCheck = {
      evaluate: jest.fn().mockResolvedValue({ isDuplicate: usedInSession }),
    };
    const challenges = new ChallengeService(redis as never);
    const history = new DeviceHistoryService(redis as never);
    return {
      redis,
      service: new CheckInSignalsService(
        verifier as never,
        challenges,
        history,
        deviceCheck as never,
      ),
    };
  };

  const collect = (
    service: CheckInSignalsService,
    userId: number,
    nonce: string | null,
    token: string | null,
    sessionId = 1,
  ) =>
    service.collect({
      userId,
      sessionId,
      location,
      device,
      integrity: { integrityToken: token, nonce },
    });

  it('gửi verifier requestHash gắn với dữ liệu điểm danh và nonce', async () => {
    const verify = jest.fn().mockResolvedValue('valid');
    const { service } = build({ requiresChallenge: true, verify });
    const nonce = await service.issueChallenge(1, 1);

    await collect(service, 1, nonce, 'token');

    const expected = createHash('sha256')
      .update(
        serializeCheckInIntegrityInput({ sessionId: 1, location, device, nonce }),
      )
      .digest('hex');
    expect(verify).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'token', nonce, requestHash: expected }),
    );
  });

  it('tắt xác minh: không cần nonce, integrity là skipped', async () => {
    const { service } = build(new OffIntegrityVerifier());
    await expect(collect(service, 1, null, 'bất kỳ')).resolves.toEqual({
      ok: true,
      signals: { integrity: 'skipped', deviceShared: false },
    });
  });

  it('thiết bị đã được người khác dùng trong chính phiên này -> DUPLICATE_DEVICE, không tiêu thụ nonce', async () => {
    const used = build(new MockIntegrityVerifier(), true);
    const nonce = await used.service.issueChallenge(1, 1);

    await expect(
      collect(used.service, 1, nonce, `mock:valid:${nonce}`),
    ).resolves.toEqual({ ok: false, reason: 'DUPLICATE_DEVICE' });
    // nonce chưa bị tiêu thụ: vẫn còn trong kho
    expect(used.redis.store.size).toBeGreaterThan(0);
    expect([...used.redis.store.keys()]).toContain(
      `attendance:challenge:${nonce}`,
    );
  });

  describe('bật xác minh (verifier giả)', () => {
    it('thiếu nonce -> INVALID_CHALLENGE', async () => {
      const { service } = build(new MockIntegrityVerifier());
      await expect(collect(service, 1, null, 'mock:valid:x')).resolves.toEqual(
        { ok: false, reason: 'INVALID_CHALLENGE' },
      );
    });

    it('nonce dùng được đúng một lần (chống replay)', async () => {
      const { service } = build(new MockIntegrityVerifier());
      const nonce = await service.issueChallenge(1, 1);
      const token = `mock:valid:${nonce}`;

      await expect(collect(service, 1, nonce, token)).resolves.toMatchObject({
        ok: true,
        signals: { integrity: 'valid' },
      });
      await expect(collect(service, 1, nonce, token)).resolves.toEqual({
        ok: false,
        reason: 'INVALID_CHALLENGE',
      });
    });

    it('nonce của user hoặc phiên khác bị từ chối và bị huỷ', async () => {
      const { service } = build(new MockIntegrityVerifier());
      const nonce = await service.issueChallenge(1, 1);

      await expect(
        collect(service, 2, nonce, `mock:valid:${nonce}`),
      ).resolves.toMatchObject({ ok: false });
      // đã bị tiêu thụ: chính chủ cũng không dùng lại được
      await expect(
        collect(service, 1, nonce, `mock:valid:${nonce}`),
      ).resolves.toMatchObject({ ok: false });

      const other = await service.issueChallenge(1, 1);
      await expect(
        collect(service, 1, other, `mock:valid:${other}`, 2),
      ).resolves.toMatchObject({ ok: false });
    });

    it('bằng chứng mang nonce khác -> invalid; thiếu token -> unavailable', async () => {
      const { service } = build(new MockIntegrityVerifier());

      const a = await service.issueChallenge(1, 1);
      await expect(
        collect(service, 1, a, 'mock:valid:khac'),
      ).resolves.toMatchObject({
        ok: true,
        signals: { integrity: 'invalid' },
      });

      const b = await service.issueChallenge(1, 1);
      await expect(collect(service, 1, b, null)).resolves.toMatchObject({
        ok: true,
        signals: { integrity: 'unavailable' },
      });
    });
  });

  it('thiết bị dùng bởi tài khoản khác bị đánh dấu, chính chủ thì không', async () => {
    const { service, redis } = build(new OffIntegrityVerifier());

    await expect(collect(service, 1, null, null)).resolves.toMatchObject({
      signals: { deviceShared: false },
    });
    await service.remember('dev-1', 1);
    await expect(collect(service, 1, null, null)).resolves.toMatchObject({
      signals: { deviceShared: false },
    });
    await expect(collect(service, 2, null, null)).resolves.toMatchObject({
      signals: { deviceShared: true },
    });

    // tài khoản thứ hai không giành được quyền sở hữu thiết bị
    await service.remember('dev-1', 2);
    expect(redis.store.get('attendance:device-owner:dev-1')?.value).toBe('1');
  });
});
