// Chạy từ server/ của từng bản đã build, chỉ dùng DB và Redis thử nghiệm trống.
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { resolve, join } = require('node:path');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');
const local = createRequire(resolve('package.json'));
const root = process.cwd();
async function main() {
  const env = process.env;
  const url = new URL(env.DATABASE_URL);
  assert.equal(env.NODE_ENV, 'test');
  assert.equal(env.REDIS_HOST, '127.0.0.1');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/verified');
  assert.equal(env.INTEGRITY_MODE, 'off');
  assert.equal(env.ATTENDANCE_SOURCE_ID, '1');
  const { NestFactory } = local('@nestjs/core');
  const { ValidationPipe } = local('@nestjs/common');
  const { SwaggerModule, DocumentBuilder } = local('@nestjs/swagger');
  const { AppModule } = local('./dist/app.module');
  const { requestAudit } = local('./dist/audit-log/request-audit');
  const { AuditLogService } = local('./dist/audit-log/audit-log.service');
  const { ResponseInterceptor } = local(
    './dist/common/interceptors/response.interceptor',
  );
  const admin = new (local('pg').Client)({ connectionString: url.href });
  await admin.connect();
  const dir = mkdtempSync(join(tmpdir(), 'gps-bench-'));
  process.chdir(dir);
  let app, driver;
  try {
    const stats = async () =>
      (
        await admin.query(
          "SELECT queryid, calls::int, left(ltrim(query), 6) AS type FROM pg_stat_statements WHERE dbid=(SELECT oid FROM pg_database WHERE datname=current_database()) AND query NOT LIKE '%pg_stat_statements%'",
        )
      ).rows;
    app = await NestFactory.create(AppModule, {
      logger: ['error'],
      abortOnError: false,
    });
    app.use(requestAudit(app.get(AuditLogService)));
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true }),
    );
    app.useGlobalInterceptors(new ResponseInterceptor());
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    );
    if (env.SPEC_OUT) writeFileSync(env.SPEC_OUT, JSON.stringify(doc));
    await app.listen(0, '127.0.0.1');
    env.API_URL = await app.getUrl();
    env.LOOPBACK_PORT = new URL(env.API_URL).port;
    assert.equal((await fetch(env.API_URL + '/health')).status, 200);
    if (process.argv.includes('--health')) {
      console.log('health OK');
      return;
    }
    assert.equal(
      (
        await admin.query(
          "SELECT count(*)::int AS n FROM users WHERE code NOT LIKE 'LOAD%'",
        )
      ).rows[0].n,
      0,
    );
    env.LOAD_DATA_PATH = join(dir, 'users.json');
    env.LOAD_USERS = '220';
    await promisify(execFile)(
      process.execPath,
      [local.resolve('tsx/cli'), 'scripts/prepare-load.ts'],
      { cwd: root, env },
    );
    driver = require('./load.cjs');
    const { run, users, readRecords, apiPrefix } = driver;
    const samples = [],
      errors = {};
    async function batch(group) {
      const start = performance.now();
      await Promise.all(
        group.map(async (user, i) => {
          await delay(i * 20);
          const t = performance.now();
          const outcome = await run(user, false);
          if (outcome === 'OK') samples.push(performance.now() - t);
          else errors[outcome] = (errors[outcome] ?? 0) + 1;
        }),
      );
      return performance.now() - start;
    }
    await batch(users.slice(0, 20));
    assert.equal(samples.length, 20, JSON.stringify(errors));
    samples.length = 0;
    await delay(300);
    const before = new Map(
      (await stats()).map((row) => [row.queryid, row.calls]),
    );
    const cpu = process.cpuUsage();
    const elapsed = await batch(users.slice(20));
    const usage = process.cpuUsage(cpu);
    await delay(500);
    const sql = {};
    for (const row of await stats()) {
      const calls = row.calls - (before.get(row.queryid) ?? 0);
      if (calls) sql[row.type] = (sql[row.type] ?? 0) + calls;
    }
    const rows = await readRecords();
    samples.sort((a, b) => a - b);
    const p = (q) =>
      Number(samples[Math.ceil(samples.length * q) - 1]?.toFixed(2));
    console.log(
      JSON.stringify({
        apiPrefix,
        ok: samples.length,
        errors,
        p50: p(0.5),
        p95: p(0.95),
        elapsed: Math.round(elapsed),
        cpuMs: Math.round((usage.user + usage.system) / 1000),
        maxRssKiB: process.resourceUsage().maxRSS,
        sql,
      }),
    );
    assert.equal(samples.length, 200);
    assert.deepEqual(
      new Set(
        rows.filter((row) => row.status === 'present').map((row) => row.userId),
      ),
      new Set(users.map((user) => user.userId)),
    );
  } finally {
    driver?.db.disconnect();
    driver?.agent.destroy();
    await app?.close();
    await admin.end();
    process.chdir(root);
    rmSync(dir, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
