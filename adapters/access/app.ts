import express, {
  type Request,
  type Response,
  type NextFunction,
} from 'express';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import type { Pool, PoolClient } from 'pg';
import { isPermissionGrant } from '@gps-attendance/shared';
import { transaction, project } from './db';
import { defaultRoles } from './permissions';

function fail(status: number): never {
  throw Object.assign(Error(), { status });
}
const id = (n: unknown) =>
  typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= 2147483647;
const list = (x: unknown): x is number[] =>
  Array.isArray(x) && x.every(id) && new Set(x).size === x.length;
const fields = (body: unknown, keys: string[]) => {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(body, k))
  )
    fail(400);
};
const roleQuery = `SELECT r.*,COALESCE((SELECT jsonb_agg(jsonb_build_object('userId',m.user_id))
 FROM access_adapter.memberships m WHERE m.role_id=r.id),'[]') AS memberships FROM access_adapter.roles r`;
async function checkUsers(db: PoolClient, actor: number, ids: number[]) {
  if (
    ids.includes(actor) ||
    (
      await db.query(
        "SELECT 1 FROM access_adapter.memberships WHERE role_id='admin' AND user_id=ANY($1::int[])",
        [ids],
      )
    ).rowCount
  )
    fail(403);
  if (
    (await db.query('SELECT id FROM users WHERE id=ANY($1::int[])', [ids]))
      .rowCount !== ids.length
  )
    fail(404);
}
async function audit(
  db: PoolClient,
  actor: number,
  action: string,
  entity: string,
  before: unknown,
  after: unknown,
) {
  await db.query(
    `INSERT INTO access_adapter.audit(actor_id,entity_id,action,old_value,new_value)
 VALUES($1,$2,$3,$4,$5)`,
    [actor, entity, action, { value: before }, { value: after }],
  );
}
export function createApp(pool: Pool, origin: string) {
  const base = new URL(origin);
  if (
    base.protocol !== 'https:' &&
    !(
      base.protocol === 'http:' &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)
    )
  )
    throw Error('HTTPS required');
  const app = express();
  app.use(express.json({ limit: '128kb' }));
  const path = '/v2/admin/roles';
  function handle(
    action: string,
    work: (db: PoolClient, actor: number, req: Request) => Promise<unknown>,
  ) {
    return async (req: Request, res: Response) => {
      const authorization = req.get('authorization');
      if (!authorization) return fail(401);
      const response = await fetch(new URL('/v2/admin/auth/access', base), {
        headers: { authorization },
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok)
        fail([401, 403].includes(response.status) ? response.status : 502);
      const { data } = await response.json();
      if (!id(data?.userId)) fail(502);
      const actor = data.userId;
      const result = await transaction(
        pool,
        async (db) => {
          const { rows } = await db.query(
            `SELECT r.permissions FROM access_adapter.roles r
 JOIN access_adapter.memberships m ON m.role_id=r.id
 JOIN users u ON u.id=m.user_id AND u.active
 JOIN accounts a ON a.user_id=u.id AND a.status='active'
 JOIN user_access p ON p.user_id=u.id AND 'dashboard.login'=ANY(p.permissions)
 JOIN attendance_sources s ON s.id=1 AND s.active
 WHERE m.user_id=$1 AND r.id='admin'`,
            [actor],
          );
          const can = (key: string) => !!rows[0]?.permissions.includes(key);
          if (!action)
            return {
              ...data,
              readRoles: can('role.read'),
              manageRoles: can('role.manage'),
              assignRoles: can('role.assign'),
              createAccount: data.createAccount && can('account.create'),
            };
          if (
            !can(action) ||
            (action === 'account.create' && !data.createAccount)
          )
            fail(403);
          return work(db, actor, req);
        },
        req.method !== 'GET',
      );
      res
        .status(req.method === 'POST' ? 201 : 200)
        .json({ success: true, data: result });
    };
  }
  app.get(
    '/v2/admin/auth/access',
    handle('', async () => null),
  );
  app.get(
    path,
    handle('role.read', async (db) => ({
      roles: (await db.query(roleQuery + ' ORDER BY r.name')).rows,
      units: (
        await db.query('SELECT name,external_id AS "externalId" FROM units')
      ).rows,
      sessions: (
        await db.query(`SELECT s.id,s.title,s.external_id AS "externalId",
 COALESCE((SELECT jsonb_agg(jsonb_build_object('userId',a.user_id)) FROM session_assignments a
 WHERE a.session_id=s.id AND (a.expires_at IS NULL OR a.expires_at>now())),'[]') AS assignments
 FROM attendance_sessions s ORDER BY s.id DESC`)
      ).rows,
    })),
  );
  const save = handle('role.manage', async (db, actor, req) => {
    const key = String(req.params.id || randomUUID());
    if (defaultRoles.some((r) => r.id === key)) fail(403);
    const before = (await db.query(roleQuery + ' WHERE r.id=$1', [key]))
      .rows[0];
    if (req.params.id && !before) fail(404);
    const members: number[] =
      before?.memberships.map((m: { userId: number }) => m.userId) ?? [];
    if (
      before?.permissions.some(
        (p: string) => !['dashboard.login', 'mobile.login'].includes(p),
      )
    )
      fail(403);
    if (req.method === 'DELETE') {
      if (members.length) fail(409);
      await db.query('DELETE FROM access_adapter.roles WHERE id=$1', [key]);
      await audit(db, actor, 'role.manage', key, before, null);
      return null;
    }
    fields(req.body, ['name', 'clients', 'rules']);
    const { name, clients, rules } = req.body;
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 80 ||
      !Array.isArray(clients) ||
      new Set(clients).size !== clients.length ||
      !clients.every((c) => c === 'dashboard.login' || c === 'mobile.login') ||
      !Array.isArray(rules) ||
      rules.length > 100 ||
      !rules.every(isPermissionGrant)
    )
      fail(400);
    await checkUsers(db, actor, members);
    const units = [
      ...new Set(rules.flatMap((g) => (g.scope === 'unit' ? [g.unitId] : []))),
    ];
    const sessions = [
      ...new Set(
        rules.flatMap((g) => (g.scope === 'assigned' ? [g.sessionId] : [])),
      ),
    ];
    if (
      (
        await db.query(
          'SELECT id FROM units WHERE external_id=ANY($1::text[])',
          [units],
        )
      ).rowCount !== units.length ||
      (
        await db.query(
          'SELECT id FROM attendance_sessions WHERE external_id=ANY($1::text[])',
          [sessions],
        )
      ).rowCount !== sessions.length
    )
      fail(404);
    await db.query(
      `INSERT INTO access_adapter.roles(id,name,permissions,grants) VALUES($1,$2,$3,$4)
 ON CONFLICT(id) DO UPDATE SET name=excluded.name,permissions=excluded.permissions,grants=excluded.grants`,
      [key, name.trim(), clients, JSON.stringify(rules)],
    );
    await project(db, members);
    const after = (await db.query(roleQuery + ' WHERE r.id=$1', [key])).rows[0];
    await audit(db, actor, 'role.manage', key, before ?? null, after);
    return after;
  });
  app.post(path, save);
  app.put(path + '/:id', save);
  app.delete(path + '/:id', save);
  app.put(
    path + '/:id/members',
    handle('role.assign', async (db, actor, req) => {
      const key = String(req.params.id);
      fields(req.body, ['add', 'remove']);
      const { add, remove } = req.body;
      if (!list(add) || !list(remove) || add.some((n) => remove.includes(n)))
        fail(400);
      const role = (await db.query(roleQuery + ' WHERE r.id=$1', [key]))
        .rows[0];
      if (!role) fail(404);
      if (
        key === 'admin' ||
        role.permissions.some(
          (p: string) => !['dashboard.login', 'mobile.login'].includes(p),
        )
      )
        fail(403);
      await checkUsers(db, actor, [...add, ...remove]);
      // Không tiếp quản tài khoản đã có quyền trực tiếp ngoài adapter.
      if (add.length) {
        const direct = await db.query(
          `SELECT p.user_id FROM user_access p
          WHERE p.user_id=ANY($1::int[]) AND (cardinality(p.permissions)>0 OR p.grants<>'[]'::jsonb OR p.risk_lockable)
          AND NOT EXISTS (SELECT FROM access_adapter.memberships m WHERE m.user_id=p.user_id)
          FOR UPDATE`,
          [add],
        );
        if (direct.rowCount) fail(409);
      }
      const before: number[] = role.memberships.map(
        (m: { userId: number }) => m.userId,
      );
      await db.query(
        'DELETE FROM access_adapter.memberships WHERE role_id=$1 AND user_id=ANY($2::int[])',
        [key, remove],
      );
      await db.query(
        'INSERT INTO access_adapter.memberships(role_id,user_id) SELECT $1,unnest($2::int[]) ON CONFLICT DO NOTHING',
        [key, add],
      );
      const changed = [
        ...add.filter((n) => !before.includes(n)),
        ...remove.filter((n) => before.includes(n)),
      ];
      await project(db, changed);
      const after = [
        ...new Set([...before.filter((n) => !remove.includes(n)), ...add]),
      ];
      await audit(db, actor, 'role.assign', key, before, after);
      return after;
    }),
  );
  app.put(
    path + '/assignments/:session/:user',
    handle('role.assign', async (db, actor, req) => {
      const session = Number(req.params.session),
        user = Number(req.params.user);
      fields(req.body, ['assigned']);
      const { assigned } = req.body;
      if (!id(session) || !id(user) || typeof assigned !== 'boolean') fail(400);
      await checkUsers(db, actor, [user]);
      if (
        !(
          await db.query('SELECT id FROM attendance_sessions WHERE id=$1', [
            session,
          ])
        ).rowCount
      )
        fail(404);
      const args = [session, user];
      const before = !!(
        await db.query(
          'SELECT 1 FROM session_assignments WHERE session_id=$1 AND user_id=$2',
          args,
        )
      ).rowCount;
      await db.query(
        assigned
          ? 'INSERT INTO session_assignments(source_id,session_id,user_id) VALUES(1,$1,$2) ON CONFLICT(session_id,user_id) DO UPDATE SET expires_at=NULL'
          : 'DELETE FROM session_assignments WHERE session_id=$1 AND user_id=$2',
        args,
      );
      await audit(
        db,
        actor,
        'role.assign',
        'assignment:' + session + ':' + user,
        before,
        assigned,
      );
      return assigned;
    }),
  );
  app.post(
    '/v2/accounts',
    handle('account.create', async (db, actor, req) => {
      fields(req.body, [
        'username',
        'password',
        'unitId',
        'code',
        'fullname',
        'groupId',
      ]);
      const { username, password, unitId, code, fullname, groupId } = req.body;
      if (
        !['participant', 'organizer'].includes(groupId) ||
        !id(unitId) ||
        ![username, password, code, fullname].every(
          (x) => typeof x === 'string' && x.trim(),
        ) ||
        username.length > 50 ||
        password.length < 6 ||
        password.length > 100
      )
        fail(400);
      const user = (
        await db.query(
          'INSERT INTO users(code,fullname,unit_id,updated_at) VALUES($1,$2,$3,now()) RETURNING id,code,fullname,unit_id AS "unitId"',
          [code, fullname, unitId],
        )
      ).rows[0];
      const account = (
        await db.query(
          'INSERT INTO accounts(user_id,username,password_hash,updated_at) VALUES($1,$2,$3,now()) RETURNING id,username,user_id AS "userId",status',
          [user.id, username, await bcrypt.hash(password, 10)],
        )
      ).rows[0];
      await db.query(
        'INSERT INTO access_adapter.memberships(user_id,role_id) VALUES($1,$2)',
        [user.id, groupId],
      );
      await project(db, [user.id]);
      await audit(db, actor, 'role.assign', groupId, null, [user.id]);
      return { user, account };
    }),
  );
  app.use((error: any, _req: Request, res: Response, _next: NextFunction) => {
    const status =
      error.code === '23505'
        ? 409
        : error.code === '23503'
          ? 404
          : [400, 401, 403, 404, 409, 413, 502].includes(error.status)
            ? error.status
            : 500;
    res.status(status).json({
      success: false,
      code: 'ACCESS_' + status,
      message: 'Không thực hiện được yêu cầu quản lý quyền.',
    });
  });
  return app;
}
