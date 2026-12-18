import { readFileSync } from 'node:fs';
import { Pool } from 'pg';
import { defaultRoles } from './permissions';
import { project } from './db';

export async function setup(url: string, demo = false) {
  if (!url) throw Error('DATABASE_URL required');
  const pool = new Pool({ connectionString: url });
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query(readFileSync(__dirname + '/schema.sql', 'utf8'));
    for (const r of defaultRoles)
      await db.query(
        'INSERT INTO access_adapter.roles(id,name,permissions,grants) VALUES ($1,$2,$3,$4) ON CONFLICT(id) DO NOTHING',
        [r.id, r.name, r.permissions, JSON.stringify(r.grants)],
      );
    if (demo) {
      const tx = db;
      await tx.query(
        'LOCK TABLE access_adapter.memberships,access_adapter.roles IN SHARE ROW EXCLUSIVE MODE',
      );
      if ((await tx.query('SELECT 1 FROM user_access LIMIT 1')).rowCount)
        throw Error('Demo requires an empty access table');
      const added =
        await tx.query(`INSERT INTO access_adapter.memberships(user_id,role_id)
 SELECT u.id,x.id FROM users u JOIN accounts a ON u.id=a.user_id
 JOIN (VALUES ('admin','ADM'),('organizer','ORG'),('participant','PAR')) x(id,prefix)
 ON u.code=x.prefix||'00'||right(a.username,2) AND a.username=x.id||right(u.code,2)
 WHERE u.source_id=1 AND NOT EXISTS(SELECT FROM user_access WHERE user_id=u.id)
 ON CONFLICT DO NOTHING RETURNING user_id`);
      if (added.rows.length !== 14)
        throw Error('Expected the demo accounts from prisma db seed');
      await project(
        tx,
        added.rows.map((r) => r.user_id),
      );
    }
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally {
    db.release();
    await pool.end();
  }
}
if (require.main === module)
  void setup(process.env.DATABASE_URL!, process.argv.includes('--demo'));
