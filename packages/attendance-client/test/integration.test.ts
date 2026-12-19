import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createIntegrationClient,
  ApiError,
  type Delegation,
} from '../sdk/server';
import { createPartnerMobileClient } from '../sdk/partner-mobile';
const options = { baseUrl: 'https://example.invalid', apiKey: 'a'.repeat(64) };
const actor: Delegation = {
  subject: 'Mã',
  grants: [{ permission: 'session.read', scope: 'own' }],
};
test('SDK dựng lại header theo chế độ, không gửi khóa qua redirect, giữ mã lỗi', async () => {
  const calls: RequestInit[] = [];
  const client = createIntegrationClient({
    ...options,
    fetch: async (url, init) => {
      calls.push(init!);
      assert.equal(init?.redirect, 'error');
      if (String(url).endsWith('/units'))
        return Response.json({ success: true, data: {} });
      return Response.json(
        { success: false, code: 'PERMISSION_FORBIDDEN', message: 'denied' },
        { status: 403 },
      );
    },
  });
  await client.syncUnits([{ externalCode: 'D', name: 'Dept' }]);
  assert.equal(
    new Headers(calls[0].headers).has('x-attendance-delegation'),
    false,
  );
  await assert.rejects(
    client.session(actor, 'S'),
    (e) =>
      e instanceof ApiError &&
      e.status === 403 &&
      e.code === 'PERMISSION_FORBIDDEN',
  );
  assert.deepEqual(
    JSON.parse(new Headers(calls[1].headers).get('x-attendance-delegation')!),
    actor,
  );
  assert.throws(() => client.mobile(actor, 'GET', '/users/me?sourceId=2'));
  assert.throws(() => client.mobile(actor, 'POST', '/sessions'));
  assert.throws(() =>
    client.mobile(actor, 'GET', '/attendance-sessions/me?x-user-code=other'),
  );
  assert.equal(calls.length, 2);
});
test('mobile chỉ gọi HTTP của app chủ', async () => {
  const seen: string[] = [];
  const client = createPartnerMobileClient(
    {
      get: async <T>(path: string) => {
        seen.push(path);
        return [] as T;
      },
      post: async () => {
        throw Error();
      },
    },
    {} as never,
  );
  await client.profile();
  await client.getSessions();
  assert.deepEqual(seen, [
    '/v2/integration/mobile/users/me',
    '/v2/integration/mobile/attendance-sessions/me',
  ]);
});

test('thử lại khi đọc quá tải, không gửi lại thao tác tạo phiên', async () => {
  let calls = 0;
  const client = createIntegrationClient({
    ...options,
    fetch: async () => {
      calls++;
      return new Response('busy', { status: 503 });
    },
  });
  await assert.rejects(client.session(actor, 'S'));
  assert.equal(calls, 3);
  await assert.rejects(
    client.createSession(actor, { externalId: 'cancel' } as never),
  );
  assert.equal(calls, 4);
});
