import { createHash } from "node:crypto";
import pg from "pg";
import { choices } from "./src/integration/attendance-grants.ts";
import { MachinePermissions } from "../../packages/shared/src/api/permissions/catalog.ts";

const key = process.env.INTEGRATION_API_KEY;
if (!/^[a-f0-9]{64}$/.test(key ?? "")) {
  throw new Error("Expected 32 random bytes in lowercase hex");
}
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  await db.query("BEGIN");
  const { rows: [{ id }] } = await db.query(
    "INSERT INTO attendance_sources(code,machine_permissions,delegation_limits) VALUES ('lms-demo', $1, $2) ON CONFLICT (code) DO UPDATE SET machine_permissions=excluded.machine_permissions, delegation_limits=excluded.delegation_limits RETURNING id",
    [MachinePermissions, JSON.stringify(choices)],
  );
  if (id === 1) throw new Error("Reserved source");
  const digest = createHash("sha256").update(key).digest("hex");
  await db.query(
    "UPDATE integration_keys SET revoked_at=now() WHERE source_id=$1 AND revoked_at IS NULL AND digest<>$2",
    [id, digest],
  );
  await db.query(
    "INSERT INTO integration_keys(source_id,digest) VALUES ($1,$2) ON CONFLICT (digest) DO NOTHING",
    [id, digest],
  );
  const result = await db.query(
    "SELECT id FROM integration_keys WHERE source_id=$1 AND digest=$2 AND revoked_at IS NULL",
    [id, digest],
  );
  if (!result.rowCount) throw new Error("Use a fresh demo key");
  await db.query("COMMIT");
  process.stdout.write(String(id));
} finally {
  await db.end();
}
