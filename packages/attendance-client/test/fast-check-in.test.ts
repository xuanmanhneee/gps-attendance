import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createAttendanceClient,
  type CheckInMetrics,
  type CheckInResponse,
} from '../src';

function fixture(response: CheckInResponse = { status: 'VALID' }) {
  const logs: CheckInMetrics[] = [];
  const signed: string[] = [];
  const state = {
    version: 1,
    time: 0,
    accuracy: 5,
    isMockLocation: false,

    reads: 0,
    challenges: 0,
    posts: 0,
    manual: false,
    devices: 0,
    wait: Promise.resolve(),
    offline: false,
    timeout: false,
    key: 'public',
    signDelay: 0,
  };
  const client = createAttendanceClient(
    {
      get: async <T>() => [] as T,
      post: async <T>(path: string, body?: unknown) => {
        if (path.endsWith('/challenge')) {
          state.challenges++;
          if (state.offline) throw new Error('offline');
          return {
            userId: 1,
            expiresInSec: 120,
            maxAccuracyMeters: 50,
            qrMaxAccuracyMeters: 75,
            nonce: 'secret' + state.challenges,
          } as T;
        }
        state.posts++;
        state.manual =
          (body as { requestReview?: boolean }).requestReview === true;
        if (state.timeout) throw new Error('timeout');
        return response as T;
      },
    },
    {
      report: (log) => logs.push(log),
      now: () => state.time,
      sessionVersion: () => state.version,
      getPublicKey: async () => state.key,
      getDevice: async () => {
        state.devices++;
        return { deviceId: 'device', model: 'model', platform: 'android' };
      },
      getLocation: async () => {
        state.reads++;
        await state.wait;
        return {
          latitude: 11,
          longitude: 22,
          accuracy: state.accuracy,
          isMockLocation: state.isMockLocation,
          timestamp: Date.now(),
        };
      },
      getIntegrity: async ({ nonce }) => {
        signed.push(nonce);
        state.time += state.signDelay;
        state.signDelay = 0;
        return {
          nonce,
          signature: 'signature',
          integrityToken: 'token',
          publicKey: state.key,
        };
      },
    },
  );
  return { client, state, logs, signed };
}

test('giữ nguyên bước tiếp theo, lý do và kết quả, không tự gửi lại', async () => {
  const responses: CheckInResponse[] = [
    { status: 'VALID' },
    {
      status: 'ACTION_REQUIRED',
      nextStep: 'SCAN_QR',
      reasons: ['UNCERTAIN_BOUNDARY'],
    },
    {
      status: 'ACTION_REQUIRED',
      nextStep: 'MEET_ORGANIZER',
      reasons: ['INTEGRITY_UNAVAILABLE'],
    },
    { status: 'REVIEW', reasons: ['RISK_REVIEW', 'LOW_ACCURACY'] },
    {
      status: 'REJECTED',
      reasons: ['MOCK_LOCATION', 'INVALID_LOCATION_TIMESTAMP'],
    },
    { status: 'REJECTED', reasons: ['INTEGRITY_FAILED'] },
  ];
  for (const response of responses) {
    const { client, state, logs } = fixture(structuredClone(response));
    assert.deepEqual(await client.checkIn(7), response);
    assert.equal(state.challenges, 1);
    assert.equal(state.posts, 1);
    assert.deepEqual(
      logs.map((log) => log.outcome),
      [response.status],
    );
  }
});

test('GPS giả lập không gợi ý QR và vẫn mang cờ mock trong payload', async () => {
  const { client, state } = fixture();
  state.accuracy = 65;
  state.isMockLocation = true;
  client.openSession(7, 'home');
  assert.equal((await client.prepareSession(7)).suggestQr, false);
  const payload = await client.buildCheckInPayload(7);
  assert.equal(payload.location.isMockLocation, true);
  assert.equal(state.posts, 0);
});

test('mở ứng dụng chuẩn bị nhưng không ký hay gửi, gặp giảng viên dùng lượt mới', async () => {
  const { client, state, signed } = fixture();
  state.accuracy = 65;
  client.openSession(1, 'home');
  assert.equal((await client.prepareSession(1)).suggestQr, true);
  assert.equal(state.posts, 0);
  assert.deepEqual(signed, []);
  await client.checkIn(1);
  assert.equal(state.manual, false);
  assert.equal(state.reads, 1);
  await client.checkIn(1, undefined, true);
  assert.equal(state.manual, true);
  assert.deepEqual(signed, ['secret1', 'secret2']);
});

test('bấm thẳng chỉ chuẩn bị máy, không tự gửi lại sau timeout', async () => {
  const { client, state } = fixture();
  client.warmDevice();
  client.warmDevice();
  assert.equal(state.reads + state.challenges, 0);
  state.timeout = true;
  await assert.rejects(client.checkIn(1), /timeout/);
  assert.equal(state.posts, 1);
  assert.equal(state.devices, 1);
  state.timeout = false;
  await client.checkIn(1);
  assert.equal(state.challenges, 2);
});

test('chi tiết, kiểm tra GPS và QR dùng chung tác vụ, bỏ quét lặp', async () => {
  const { client, state, logs } = fixture();
  let resolve!: () => void;
  state.wait = new Promise<void>((done) => {
    resolve = done;
  });
  client.openSession(1, 'detail');
  const gps = client.prepareSession(1);
  state.time = 5;
  client.openSession(1, 'camera');
  const again = client.prepareSession(1);
  const result = client.checkIn(1, 'secret-qr');
  await assert.rejects(client.checkIn(1, 'secret-qr'), /progress/);
  assert.equal(state.posts, 0);
  resolve();
  await Promise.all([gps, again, result]);
  assert.equal(state.reads, 1);
  assert.equal(state.challenges, 1);
  assert.equal(state.posts, 1);
  assert.equal(logs[0].reused, true);
  assert.equal(logs[0].detailAt, 0);
  assert.equal(logs[0].cameraAt, 5);
  assert.doesNotMatch(
    JSON.stringify(logs),
    /secret|latitude|longitude|public|userId|deviceId/,
  );
});

test('tuổi mẫu tại lúc ký và làm mới challenge khi ký chậm', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 });
  for (const age of [10000, 10001]) {
    const { client, state, logs, signed } = fixture();
    client.openSession(1, 'detail');
    await client.prepareSession(1);
    t.mock.timers.tick(age);
    state.time = 109999;
    state.signDelay = 1;
    await client.checkIn(1);
    assert.equal(state.reads, age === 10000 ? 1 : 2);
    assert.equal(logs[0].expiredGps, age > 10000);
    assert.deepEqual(signed, ['secret1', 'secret2']);
    assert.equal(state.posts, 1);
  }
});

test('rời phiên không dùng lại GPS và nonce, bỏ lỗi GPS đến sau khi hủy', async () => {
  const { client, state, signed } = fixture();
  client.openSession(1, 'detail');
  await client.prepareSession(1);
  client.openSession(2, 'camera');
  await client.checkIn(2);
  assert.equal(state.reads, 2);
  assert.deepEqual(signed, ['secret2']);
  let reject!: (error: Error) => void;
  state.wait = new Promise<void>((_, fail) => {
    reject = fail;
  });
  client.openSession(3, 'camera');
  const prep = client.prepareSession(3);
  const result = client.checkIn(3);
  await Promise.resolve();
  client.cancelPreparation();
  reject(new Error('gps'));
  await assert.rejects(prep);
  await assert.rejects(result);
  assert.equal(state.reads, 3);
  assert.equal(state.posts, 1);
});

test('challenge lỗi lúc chuẩn bị chỉ lấy lại challenge', async () => {
  const { client, state } = fixture();
  state.offline = true;
  client.openSession(1, 'camera');
  await client.prepareSession(1);
  state.offline = false;
  await client.checkIn(1);
  assert.equal(state.reads, 1);
  assert.equal(state.challenges, 2);
});

test('hủy camera, đổi phiên, đăng xuất hoặc đổi khóa đều bỏ kết quả muộn', async () => {
  for (const action of ['cancel', 'switch', 'logout', 'key']) {
    const { client, state } = fixture();
    client.openSession(1, 'camera');
    await client.prepareSession(1);
    const result = client.checkIn(1);
    if (action === 'cancel') client.cancelPreparation();
    if (action === 'switch') client.openSession(2, 'detail');
    if (action === 'logout') state.version++;
    if (action === 'key') state.key = 'new';
    await assert.rejects(result, /changed/);
    assert.equal(state.posts, 0);
  }
});
