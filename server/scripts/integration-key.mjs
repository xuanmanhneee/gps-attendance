import { createHash, randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import pg from 'pg';

const [mode, source, value] = process.argv.slice(2);
if (
  !process.env.DATABASE_URL ||
  !source ||
  !value ||
  !['issue', 'revoke'].includes(mode) ||
  (mode === 'issue' && !isAbsolute(value))
)
  throw Error(
    'integration-key.mjs issue <source> <absolute secret file> | revoke <source> <key UUID>',
  );
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  await db.query('BEGIN');
  if (mode === 'issue') {
    const secret = randomBytes(32).toString('hex');
    const digest = createHash('sha256').update(secret).digest('hex');
    const result = await db.query(
      'INSERT INTO integration_keys (source_id,digest) SELECT id,$2 FROM attendance_sources WHERE code=$1 AND active AND id>1 RETURNING id,source_id',
      [source, digest],
    );
    if (result.rowCount !== 1) throw Error('Unknown or inactive source');
    await writeFile(value, secret, { flag: 'wx', mode: 0o600 });
    await db.query('COMMIT');
    console.log(result.rows[0]);
  } else {
    const result = await db.query(
      'UPDATE integration_keys k SET revoked_at=now() FROM attendance_sources s WHERE k.source_id=s.id AND s.code=$1 AND k.id=$2 AND k.revoked_at IS NULL',
      [source, value],
    );
    if (result.rowCount !== 1) throw Error('Unknown or revoked key');
    await db.query('COMMIT');
  }
} finally {
  await db.end();
}
