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
  const digest = createHash("sha256").update(key).digest("hex");
  const result = await db.query(
    "INSERT INTO integration_keys(digest,machine_permissions,delegation_limits) VALUES ($1,$2,$3) ON CONFLICT (digest) DO NOTHING RETURNING id",
    [digest, MachinePermissions, JSON.stringify(choices)],
  );
  if (!result.rowCount) throw new Error("Use a fresh demo key");
  console.log(result.rows[0].id);
} finally {
  await db.end();
}
