import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { createApp } from './app';
import { setup } from './setup';
import { connect } from './db';

async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address === 'object');
  return 'http://127.0.0.1:' + address.port;
}

it('gán nhóm, hợp quyền, đổi tên, thu hồi và cách ly DB', async (t) => {
  const url = process.env.POSTGRES_RECOVERY_TEST_URL;
  assert(url && url === process.env.DATABASE_URL, 'Cần DB test riêng');
  await setup(url);
  const db = new Pool({ connectionString: url }),
    adapter = connect(url);
  const prefix = randomUUID();
  const unit = (
    await db.query('INSERT INTO units(level,name) VALUES(0,$1) RETURNING id', [
      prefix,
    ])
  ).rows[0].id;
  const users: number[] = [];
  t.after(async () => {
    await db.query('DELETE FROM access_adapter.audit WHERE actor_id=$1', [
      users[0],
    ]);
    await db.query(
      'DELETE FROM accounts WHERE user_id IN (SELECT id FROM users WHERE unit_id=$1)',
      [unit],
    );
    await db.query('DELETE FROM users WHERE unit_id=$1', [unit]);
    await db.query('DELETE FROM access_adapter.roles WHERE name LIKE $1', [
      prefix + '%',
    ]);
    await db.query('DELETE FROM units WHERE id=$1', [unit]);
    await Promise.all([db.end(), adapter.end()]);
  });
  for (const suffix of ['root', 'a', 'b']) {
    const code = prefix + suffix;
    const { id } = (
      await db.query(
        'INSERT INTO users(code,fullname,unit_id,updated_at) VALUES($1,$1,$2,now()) RETURNING id',
        [code, unit],
      )
    ).rows[0];
    users.push(id);
    await db.query(
      "INSERT INTO accounts(user_id,username,password_hash,updated_at) VALUES($1,$2,'unused',now())",
      [id, code],
    );
  }
  const [actor, a, b] = users;
  await db.query(
    "INSERT INTO access_adapter.memberships(user_id,role_id) VALUES($1,'admin')",
    [actor],
  );
  await db.query(
    "INSERT INTO user_access(user_id,permissions) VALUES($1,ARRAY['dashboard.login','account.create'])",
    [actor],
  );
  const auth = createServer((req, res) => {
    assert.equal(req.url, '/v2/admin/auth/access');
    res.end(
      JSON.stringify({
        success: true,
        data: {
          userId: req.headers.authorization === 'Bearer admin' ? actor : a,
          createAccount: true,
        },
      }),
    );
  });
  const app = createServer(createApp(adapter, await listen(auth)));
  const origin = await listen(app);
  t.after(() => {
    app.close();
    auth.close();
  });
  const path = '/v2/admin/roles';
  async function call(
    method: string,
    route: string,
    status: number,
    body?: unknown,
    token = 'admin',
  ) {
    const res = await fetch(origin + route, {
      method,
      headers: {
        authorization: 'Bearer ' + token,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const result = await res.json();
    assert.equal(
      res.status,
      status,
      method + ' ' + route + ' ' + JSON.stringify(result),
    );
    return result.data;
  }
  await call('GET', path, 403, undefined, 'user');
  const catalog = await call('GET', path, 200);
  assert(catalog.roles.length >= 3);
  const reader = {
    name: prefix + 'reader',
    clients: ['dashboard.login'],
    rules: [{ permission: 'session.list', scope: 'all' }],
  };
  await call('POST', path, 400, {
    ...reader,
    rules: [{ permission: 'role.manage', scope: 'all' }],
  });
  const group = path + '/' + (await call('POST', path, 201, reader)).id;
  const members = (
    route: string,
    add: number[],
    remove: number[],
    status = 200,
  ) => call('PUT', route + '/members', status, { add, remove });
  await members(path + '/admin', [a], [], 403);
  await members(group, [actor], [], 403);
  await Promise.all([members(group, [a], []), members(group, [b], [])]);
  await call('DELETE', group, 409);
  const read = async (user: number) =>
    (
      await db.query(
        'SELECT permissions,grants FROM user_access WHERE user_id=$1',
        [user],
      )
    ).rows[0];
  assert.deepEqual((await read(b)).grants, reader.rules);
  await members(path + '/participant', [a], []);
  await members(path + '/participant', [], [b]);
  assert.deepEqual((await read(b)).grants, reader.rules);
  await call('PUT', group, 200, {
    ...reader,
    name: prefix + 'renamed',
    rules: [],
  });
  assert.deepEqual((await read(b)).grants, []);
  await members(group, [], [a, b]);
  assert.deepEqual((await read(a)).permissions, ['mobile.login']);
  assert.deepEqual((await read(b)).permissions, []);
  await db.query(
    "UPDATE user_access SET permissions=ARRAY['mobile.login'] WHERE user_id=$1",
    [b],
  );
  await members(group, [b], [], 409);
  assert.deepEqual((await read(b)).permissions, ['mobile.login']);
  await call('DELETE', group, 200);
  const input = {
    username: prefix,
    code: prefix,
    fullname: 'Test',
    password: 'example123',
    unitId: unit,
    groupId: 'participant',
  };
  await call('POST', '/v2/accounts', 400, { ...input, groupId: 'admin' });
  const created = await call('POST', '/v2/accounts', 201, input);
  assert.deepEqual((await read(created.user.id)).permissions, ['mobile.login']);
  await call('POST', '/v2/accounts', 409, input);
  assert(
    (
      await db.query(
        'SELECT 1 FROM access_adapter.audit WHERE actor_id=$1 AND action=$2',
        [actor, 'role.assign'],
      )
    ).rowCount,
  );
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE gps_attendance_local');
    await assert.rejects(client.query('SELECT * FROM access_adapter.roles'), {
      code: '42501',
    });
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});
