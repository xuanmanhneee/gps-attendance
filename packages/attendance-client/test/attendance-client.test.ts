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
      timestamp: 1,
      isMockLocation: false,
    }),
    getDevice: async () => ({
      deviceId: 'device-1',
      platform: 'android',
      model: 'test',
    }),
    getIntegrity: async ({ sessionId }) => ({
      integrityToken: `token-${sessionId}`,
    }),
  });

  await client.getSessions();
  await client.checkIn(7);

  assert.equal(getPath, '/v0/attendance-sessions/me');
  assert.equal(postPath, '/v0/attendance/check-in');
  assert.equal(submitted?.sessionId, 7);
  assert.equal(submitted?.integrity.integrityToken, 'token-7');
  assert.equal(submitted?.device.deviceId, 'device-1');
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
          path === '/v0/attendance/challenge'
            ? { nonce: 'n-123', expiresInSec: 120 }
            : { status: 'VALID' }
        ) as T;
      },
    },
    {
      getLocation: async () => ({
        latitude: 1,
        longitude: 1,
        accuracy: 5,
        timestamp: 1,
        isMockLocation: false,
      }),
      getDevice: async () => ({ deviceId: 'd', platform: 'android', model: 'm' }),
      getIntegrity: async ({ nonce }) => {
        seenNonces.push(nonce);
        return { integrityToken: `mock:valid:${nonce}` };
      },
    },
  );

  await client.checkIn(7);

  assert.deepEqual(posts.map((p) => p.path), [
    '/v0/attendance/challenge',
    '/v0/attendance/check-in',
  ]);
  assert.deepEqual(posts[0].body, { sessionId: 7 });
  assert.deepEqual(seenNonces, ['n-123']);
  assert.deepEqual((posts[1].body as CheckInRequest).integrity, {
    integrityToken: 'mock:valid:n-123',
    nonce: 'n-123',
  });
});

test('nonce rỗng (server tắt xác minh) thì không gửi nonce', async () => {
  let submitted: CheckInRequest | undefined;
  const client = createAttendanceClient(
    {
      get: async <T>() => [] as T,
      post: async <T>(path: string, body?: unknown) => {
        if (path === '/v0/attendance/challenge') {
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
        timestamp: 1,
        isMockLocation: false,
      }),
      getDevice: async () => ({ deviceId: 'd', platform: 'android', model: 'm' }),
      getIntegrity: async ({ nonce }) => {
        assert.equal(nonce, null);
        return { integrityToken: null };
      },
    },
  );

  await client.checkIn(7);
  assert.deepEqual(submitted?.integrity, { integrityToken: null });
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
});
