import { Pool, type PoolClient } from 'pg';
import { combineAccess } from './permissions';

export function connect(url: string) {
  if (!url) throw Error('ACCESS_DATABASE_URL required');
  const config = new URL(url);
  config.searchParams.set(
    'options',
    '-c role=gps_access_adapter -c gps.source_id=1',
  );
  return new Pool({ connectionString: config.toString() });
}

export async function transaction<T>(
  pool: Pool,
  run: (db: PoolClient) => Promise<T>,
  write = true,
) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    if (write)
      await db.query(
        'LOCK TABLE access_adapter.memberships,access_adapter.roles IN SHARE ROW EXCLUSIVE MODE',
      );
    const result = await run(db);
    await db.query('COMMIT');
    return result;
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally {
    db.release();
  }
}

// Tính lại từ tất cả nhóm trong cùng giao dịch, kể cả khi vừa gỡ nhóm cuối.
export async function project(db: PoolClient, ids: number[]) {
  if (!ids.length) return;
  const { rows } = await db.query(
    `SELECT m.user_id,r.id,r.permissions,r.grants
 FROM access_adapter.memberships m JOIN access_adapter.roles r ON r.id=m.role_id
 WHERE m.user_id=ANY($1::int[])`,
    [ids],
  );
  const groups = new Map<number, Parameters<typeof combineAccess>[0]>();
  for (const row of rows) {
    const list = groups.get(row.user_id) ?? [];
    list.push(row);
    groups.set(row.user_id, list);
  }
  const data = ids.map((user_id) => {
    const roles = groups.get(user_id) ?? [];
    const { permissions, grants } = combineAccess(roles);
    return {
      user_id,
      permissions: permissions.filter((code) =>
        [
          'account.read',
          'account.create',
          'mobile.login',
          'dashboard.login',
        ].includes(code),
      ),
      grants,
      risk_lockable: roles.some((r) => r.id === 'participant'),
    };
  });
  await db.query(
    `INSERT INTO user_access(user_id,permissions,grants,risk_lockable)
 SELECT user_id,permissions,grants,risk_lockable FROM jsonb_to_recordset($1) AS x(user_id int,permissions text[],grants jsonb,risk_lockable boolean)
 ON CONFLICT(user_id) DO UPDATE SET permissions=excluded.permissions, grants=excluded.grants,risk_lockable=excluded.risk_lockable`,
    [JSON.stringify(data)],
  );
}
