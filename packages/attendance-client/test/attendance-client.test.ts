import {
  createHttpClient,
  deviceProofMessage,
  serverNow,
} from '@gps-attendance/shared';
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  type AttendanceHttpClient,
  type CheckInRequest,
  type MyAttendanceSessionResponse,
  canCheckIn,
  createAttendanceClient,
  getParticipantSessionStatus,
} from '../src/index';

test('giữ đúng nội dung ký đăng ký và điểm danh của ứng dụng đã cài', () => {
  const device = {
    deviceId: 'd1',
    platform: 'android',
    model: 'Máy thử',
  } as const;
  const location = {
    latitude: 11.9,
    longitude: 108.4,
    accuracy: 5.5,
    timestamp: 1700000000000.6,
    isMockLocation: true,
  };
  assert.equal(
    deviceProofMessage(8, 'n', device, 'pk'),
    '["gps-register-v1",8,"n","pk","d1","android","Máy thử"]',
  );
  assert.equal(
    deviceProofMessage(8, 'n', device, 'pk', { sessionId: 7, location }),
    '["gps-check-in-v1",8,"n","pk","d1","android","Máy thử",7,11.9,108.4,5.5,1700000000001,true]',
  );
});

test('owns session and check-in requests', async () => {
  let submitted: CheckInRequest | undefined;
  let getPath: string | undefined;
  let postPath: string | undefined;
  const httpClient: AttendanceHttpClient = {
    get: async <T>(path: string) => {
      getPath = path;
      return [] as T;
    },
    post: async <T>(path: string, body?: unknown) => {
      if (path.endsWith('/challenge'))
        return { userId: 1, nonce: 'n', expiresInSec: 120 } as T;
      postPath = path;
      submitted = body as CheckInRequest;
      return { status: 'VALID' } as T;
    },
  };
  const client = createAttendanceClient(httpClient, {
    getLocation: async () => ({
      latitude: 11.94,
      longitude: 108.45,
      accuracy: 5,
      timestamp: Date.now(),
      isMockLocation: false,
    }),
    getDevice: async () => ({
      deviceId: 'device-1',
      platform: 'android',
      model: 'test',
    }),
    getIntegrity: async ({ sessionId, nonce }) => ({
      nonce,
      publicKey: 'key',
      signature: 'signature',
      integrityToken: `token-${sessionId}`,
    }),
  });

  await client.getSessions();
  await client.checkIn(7);

  assert.equal(getPath, '/v2/attendance-sessions/me');
  assert.equal(postPath, '/v2/attendance/check-in');
  assert.equal(submitted?.sessionId, 7);
  assert.equal(submitted?.integrity.integrityToken, 'token-7');
  assert.equal(submitted?.device.deviceId, 'device-1');
  assert.equal(submitted?.qrToken, undefined);

  await client.getSessions({ scope: 'history', before: 55, limit: 21 });
  assert.equal(
    getPath,
    '/v2/attendance-sessions/me?scope=history&before=55&limit=21',
  );
  await client.checkIn(7, 'shared-qr');
  assert.equal(submitted?.qrToken, 'shared-qr');
});

test('xin challenge trước khi dựng bằng chứng và gửi nonce kèm check-in', async () => {
  const posts: Array<{ path: string; body: unknown }> = [];
  const seenNonces: Array<string | null> = [];
  const client = createAttendanceClient(
    {
      get: async <T>() => [] as T,
      post: async <T>(path: string, body?: unknown) => {
        posts.push({ path, body });
        return (
          path === '/v2/attendance/challenge'
            ? { userId: 8, nonce: 'n-123', expiresInSec: 120 }
            : { status: 'VALID' }
        ) as T;
      },
    },
    {
      getLocation: async () => ({
        latitude: 1,
        longitude: 1,
        accuracy: 5,
        timestamp: Date.now(),
        isMockLocation: false,
      }),
      getDevice: async () => ({
        deviceId: 'd',
        platform: 'android',
        model: 'm',
      }),
      getIntegrity: async ({ nonce, userId }) => {
        assert.equal(userId, 8);
        seenNonces.push(nonce);
        return {
          nonce,
          publicKey: 'key',
          signature: 'signature',
          integrityToken: `mock:valid:${nonce}`,
        };
      },
    },
  );

  await client.checkIn(7);

  assert.deepEqual(
    posts.map((p) => p.path),
    ['/v2/attendance/challenge', '/v2/attendance/check-in'],
  );
  assert.deepEqual(posts[0].body, { sessionId: 7 });
  assert.deepEqual(seenNonces, ['n-123']);
  assert.deepEqual((posts[1].body as CheckInRequest).integrity, {
    publicKey: 'key',
    signature: 'signature',
    integrityToken: 'mock:valid:n-123',
    nonce: 'n-123',
  });
});

test('lấy challenge song song với GPS, làm mới nonce gần hết hạn và dừng khi đổi tài khoản', async () => {
  let version = 1;
  let calls = 0;
  let switchAccount = false;
  const client = createAttendanceClient(
    {
      get: async <T>() => [] as T,
      post: async <T>(path: string) => {
        assert.equal(path, '/v2/attendance/challenge');
        return {
          nonce: 'n' + ++calls,
          userId: 1,
          expiresInSec: calls === 1 ? 5 : 120,
        } as T;
      },
    },
    {
      sessionVersion: () => version,
      getLocation: async () => {
        await Promise.resolve();
        assert.ok(calls > 0);
        if (switchAccount) version++;
        return {
          latitude: 1,
          longitude: 2,
          accuracy: 3,
          timestamp: Date.now(),
          isMockLocation: false,
        };
      },
      getDevice: async () => ({
        deviceId: 'x',
        model: 'm',
        platform: 'android',
      }),
      getIntegrity: async ({ nonce }) => ({
        nonce,
        signature: 's',
        publicKey: 'p',
        integrityToken: null,
      }),
    },
  );
  assert.equal((await client.buildCheckInPayload(5)).integrity.nonce, 'n2');
  switchAccount = true;
  await assert.rejects(client.buildCheckInPayload(5), /session changed/);
});

test('không gửi điểm danh khi thiếu challenge', async () => {
  let submitted: CheckInRequest | undefined;
  const client = createAttendanceClient(
    {
      get: async <T>() => [] as T,
      post: async <T>(path: string, body?: unknown) => {
        if (path === '/v2/attendance/challenge') {
          return { nonce: '', expiresInSec: 0 } as T;
        }
        submitted = body as CheckInRequest;
        return { status: 'VALID' } as T;
      },
    },
    {
      getLocation: async () => ({
        latitude: 1,
        longitude: 1,
        accuracy: 5,
        timestamp: Date.now(),
        isMockLocation: false,
      }),
      getDevice: async () => ({
        deviceId: 'd',
        platform: 'android',
        model: 'm',
      }),
      getIntegrity: async () => assert.fail('Không ký nếu thiếu challenge'),
    },
  );

  await assert.rejects(client.checkIn(7), /Invalid device challenge/);
  assert.equal(submitted, undefined);
});

test('không gửi điểm danh nếu adapter thiếu chữ ký', async () => {
  const client = createAttendanceClient(
    {
      get: async <T>() => [] as T,
      post: async <T>(path: string) => {
        assert.equal(path, '/v2/attendance/challenge');
        return { userId: 1, nonce: 'nonce', expiresInSec: 120 } as T;
      },
    },
    {
      getLocation: async () => ({
        latitude: 1,
        longitude: 1,
        accuracy: 5,
        timestamp: Date.now(),
        isMockLocation: false,
      }),
      getDevice: async () => ({
        deviceId: 'd',
        platform: 'android',
        model: 'm',
      }),
      getIntegrity: async ({ nonce }) => ({
        nonce,
        publicKey: 'key',
        signature: '',
        integrityToken: null,
      }),
    },
  );
  await assert.rejects(client.checkIn(7), /Missing device signature/);
});

test('derives participant status before deciding check-in eligibility', () => {
  const session: MyAttendanceSessionResponse = {
    id: 1,
    title: 'Session',
    openAt: '2026-11-10T01:00:00.000Z',
    closeAt: '2026-11-10T02:00:00.000Z',
    status: 'cancelled',
    myAttendance: {
      status: 'absent',
      checkedInAt: null,
    },
  };

  const cancelledStatus = getParticipantSessionStatus(session);
  assert.equal(cancelledStatus, 'cancelled');
  assert.equal(canCheckIn(cancelledStatus), false);

  const openStatus = getParticipantSessionStatus({
    ...session,
    status: 'open',
  });
  assert.equal(openStatus, 'absent');
  assert.equal(canCheckIn(openStatus), true);
  for (const status of ['open', 'closed'] as const) {
    const pending = getParticipantSessionStatus({
      ...session,
      status,
      myAttendance: { ...session.myAttendance, reviewState: 'pending' },
    });
    assert.equal(pending, 'review');
    assert.equal(canCheckIn(pending, status), status === 'open');
    const locked = getParticipantSessionStatus({
      ...session,
      status,
      myAttendance: { ...session.myAttendance, reviewState: 'locked' },
    });
    assert.equal(locked, 'locked');
    assert.equal(canCheckIn(locked), false);
    assert.equal(
      getParticipantSessionStatus({
        ...session,
        status,
        myAttendance: { ...session.myAttendance, status: 'present' },
      }),
      'present',
    );
  }
});

test('đồng bộ lại sau khi đồng hồ lệch nhanh hoặc chậm', async (t) => {
  const client = createHttpClient('https://example.invalid');
  for (const shift of [-3600000, 3600000, 0]) {
    const time = Date.now() + shift;
    t.mock.method(globalThis, 'fetch', async () =>
      Response.json(
        { success: true, data: [] },
        { headers: { 'X-Server-Time': String(time) } },
      ),
    );
    await client.get('/time');
    assert.ok(Math.abs(serverNow() - time) < 1000);
    t.mock.restoreAll();
  }
});
