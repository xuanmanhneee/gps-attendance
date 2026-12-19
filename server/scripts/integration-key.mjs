import { createHash, randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import pg from 'pg';

const [mode, value] = process.argv.slice(2);
if (
  !process.env.DATABASE_URL ||
  !value ||
  !['issue', 'revoke'].includes(mode) ||
  (mode === 'issue' && !isAbsolute(value))
)
  throw Error(
    'integration-key.mjs issue <absolute secret file> | revoke <key UUID>',
  );
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  await db.query('BEGIN');
  if (mode === 'issue') {
    const secret = randomBytes(32).toString('hex');
    const digest = createHash('sha256').update(secret).digest('hex');
    const result = await db.query(
      'INSERT INTO integration_keys (digest) VALUES ($1) RETURNING id',
      [digest],
    );
    await writeFile(value, secret, { flag: 'wx', mode: 0o600 });
    await db.query('COMMIT');
    console.log(result.rows[0]);
  } else {
    const result = await db.query(
      'UPDATE integration_keys SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL',
      [value],
    );
    if (result.rowCount !== 1) throw Error('Unknown or revoked key');
    await db.query('COMMIT');
  }
} finally {
  await db.end();
}
