import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import {
  deviceProofMessage,
  serializeCheckInIntegrityInput,
} from '@gps-attendance/shared';
import { createIntegrityVerifier } from '../../src/integrity/integrity.module';
import { MockIntegrityVerifier } from '../../src/integrity/mock-integrity.verifier';
import { OffIntegrityVerifier } from '../../src/integrity/off-integrity.verifier';
import { PlayIntegrityVerifier } from '../../src/integrity/play-integrity.verifier';
import { ChallengeService } from '../../src/check-in/signals/challenge.service';
import { CheckInSignalsService } from '../../src/check-in/signals/check-in-signals.service';
import { DeviceHistoryService } from '../../src/check-in/signals/device-history.service';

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
    process.env.INTEGRITY_MODE = 'unknown';
    expect(() => createIntegrityVerifier()).toThrow(/không hợp lệ/);
  });

  it('play cần package name', () => {
    process.env.INTEGRITY_MODE = 'play';
    delete process.env.PLAY_INTEGRITY_PACKAGE_NAME;
    expect(() => createIntegrityVerifier()).toThrow(
      /PLAY_INTEGRITY_PACKAGE_NAME/,
    );
  });

  it('play dùng Play Integrity verifier', () => {
    process.env.INTEGRITY_MODE = 'play';
    process.env.PLAY_INTEGRITY_PACKAGE_NAME = 'com.gpsattendance.mobile';
    process.env.GOOGLE_APPLICATION_CREDENTIALS = 'test.json';
    expect(createIntegrityVerifier()).toBeInstanceOf(PlayIntegrityVerifier);
  });
});

describe('PlayIntegrityVerifier', () => {
  it('thiết bị không có token -> unavailable, không gọi Google', async () => {
    const verifier = Object.create(
      PlayIntegrityVerifier.prototype,
    ) as PlayIntegrityVerifier;
    await expect(
      verifier.verify({
        platform: 'android',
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
        platform: 'android',
        nonce: 'n1',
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

  const build = (
    verifier: unknown,
    usedInSession = false,
    trustStatus = 'TRUSTED',
  ) => {
    const redis = new FakeRedis();
    const deviceCheck = {
      evaluate: jest.fn().mockResolvedValue({ isDuplicate: usedInSession }),
    };
    const devices = {
      register: jest
        .fn()
        .mockResolvedValue({ id: 9, trustStatus, approved: false }),
    };
    const challenges = new ChallengeService(redis as never);
    const history = new DeviceHistoryService(redis as never);
    return {
      redis,
      devices,
      service: new CheckInSignalsService(
        verifier as never,
        challenges,
        history,
        deviceCheck as never,
        devices as never,
      ),
    };
  };

  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const publicKey = pair.publicKey
    .export({ format: 'der', type: 'spki' })
    .toString('base64');
  const fingerprint = createHash('sha256')
    .update(Buffer.from(publicKey, 'base64'))
    .digest('hex');
  const location = {
    latitude: 10,
    longitude: 106,
    accuracy: 8,
    timestamp: 123,
    isMockLocation: false,
  };
  const collect = async (
    service: CheckInSignalsService,
    userId: number,
    nonce: string | null,
    token: string | null,
    sessionId = 1,
    tamper = false,
    score = 0,
  ) => {
    if (nonce === null) nonce = await service.issueChallenge(userId, sessionId);
    const message = deviceProofMessage(userId, nonce, device, publicKey, {
      location,
      sessionId,
    });
    const signature = sign(
      'sha256',
      Buffer.from(message),
      pair.privateKey,
    ).toString('base64');
    return service.collect({
      bindPayload: true,
      score,
      userId,
      sessionId,
      device,
      location: tamper ? { ...location, latitude: 1 } : location,
      integrity: { integrityToken: token, nonce, publicKey, signature },
    });
  };

  it('không đăng ký khi dữ liệu GPS đã thay đổi sau khi ký', async () => {
    const { service, devices } = build(new OffIntegrityVerifier());
    await expect(collect(service, 1, null, null, 1, true)).resolves.toEqual({
      ok: false,
      reason: 'INVALID_DEVICE_PROOF',
    });
    expect(devices.register).not.toHaveBeenCalled();
  });

  it('đăng ký theo user và thiết bị, chuyển trạng thái chưa duyệt tới validation', async () => {
    const { service, devices } = build(
      new OffIntegrityVerifier(),
      false,
      'UNVERIFIED',
    );
    await expect(collect(service, 7, null, null)).resolves.toMatchObject({
      ok: true,
      signals: { trustStatus: 'UNVERIFIED' },
    });
    expect(devices.register).toHaveBeenCalledWith(
      7,
      device,
      {
        publicKey,
        fingerprint,
      },
      1,
    );
  });

  it('kiểm tra lại ưu tiên theo điểm và đình chỉ khi gửi', async () => {
    const { service, devices } = build(new OffIntegrityVerifier());
    devices.register.mockResolvedValue({
      id: 9,
      trustStatus: 'TRUSTED',
      approved: true,
      eligible: true,
    });
    for (const score of [19, 20, 40])
      expect(
        await collect(service, 1, null, null, 8, false, score),
      ).toMatchObject({ signals: { cleanDevice: score === 19 } });
    const nonce = await service.issueChallenge(1, 8);
    await service.suspend(fingerprint);
    expect(await collect(service, 1, nonce, null, 8)).toMatchObject({
      signals: { cleanDevice: false },
    });
  });

  it('chỉ tra cache với máy sạch và điểm dưới 20', async () => {
    const { service, devices } = build(new OffIntegrityVerifier());
    for (const [user, score] of [
      [1, 19],
      [1, 19],
      [1, 20],
      [2, 0],
      [1, 0],
    ])
      await collect(service, user, null, null, 8, false, score);
    expect(devices.register.mock.calls.map((args) => args[3])).toEqual([
      8,
      8,
      undefined,
      8,
      8,
    ]);
  });

  it('gửi verifier requestHash gắn với dữ liệu điểm danh và nonce', async () => {
    const verify = jest.fn().mockResolvedValue('valid');
    const { service } = build({ requiresChallenge: true, verify });
    const nonce = await service.issueChallenge(1, 1);

    await collect(service, 1, nonce, 'token');

    const expected = createHash('sha256')
      .update(
        serializeCheckInIntegrityInput({
          sessionId: 1,
          location,
          device,
          nonce,
        }),
      )
      .digest('hex');
    expect(verify).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'token', nonce, requestHash: expected }),
    );
  });

  it('từ chối thiết bị bị chặn ngay cả khi tắt integrity', async () => {
    const { service } = build(new OffIntegrityVerifier(), false, 'BLOCKED');
    await expect(collect(service, 7, null, null)).resolves.toEqual({
      ok: false,
      reason: 'DEVICE_BLOCKED',
    });
  });

  it('tắt xác minh: vẫn cần chữ ký, integrity là skipped', async () => {
    const { service } = build(new OffIntegrityVerifier());
    await expect(collect(service, 1, null, 'bất kỳ')).resolves.toMatchObject({
      ok: true,
      signals: {
        integrity: 'skipped',
        deviceShared: false,
        trustStatus: 'TRUSTED',
      },
    });
  });

  it('thiết bị đã được người khác dùng trong chính phiên này -> DUPLICATE_DEVICE, tiêu thụ nonce', async () => {
    const used = build(new MockIntegrityVerifier(), true);
    const nonce = await used.service.issueChallenge(1, 1);

    await expect(
      collect(used.service, 1, nonce, `mock:valid:${nonce}`),
    ).resolves.toEqual({ ok: false, reason: 'DUPLICATE_DEVICE' });
    expect(
      await used.redis.get('attendance:duplicate-device:' + fingerprint),
    ).toBe('1');
  });

  describe('bật xác minh (verifier giả)', () => {
    it('thiếu nonce -> INVALID_CHALLENGE', async () => {
      const { service } = build(new MockIntegrityVerifier());
      await expect(collect(service, 1, '', 'mock:valid:x')).resolves.toEqual({
        ok: false,
        reason: 'INVALID_CHALLENGE',
      });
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
        ok: false,
        reason: 'INTEGRITY_FAILED',
      });

      const b = await service.issueChallenge(1, 1);
      await expect(collect(service, 1, b, null)).resolves.toMatchObject({
        ok: true,
        signals: { integrity: 'unavailable' },
      });
    });
  });

  it('máy mượn khác phiên không bị phạt, chỉ dừng cache sau lượt trùng', async () => {
    const { service, devices } = build(new OffIntegrityVerifier());
    for (const user of [1, 2, 1]) {
      const result = await collect(service, user, null, null, user);
      expect(result).toMatchObject({ signals: { deviceShared: false } });
    }
    await service.suspend(fingerprint);
    await collect(service, 1, null, null, 3);
    expect(devices.register.mock.calls.map((args) => args[3])).toEqual([
      1,
      2,
      1,
      undefined,
    ]);
  });
});
