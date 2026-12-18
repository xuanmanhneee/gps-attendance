const assert = require('node:assert/strict');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('./dist/app.module.js');
const { sessionId, users, classes } = require('/perf-data/load-data.json');
const groups = classes ?? [{ sessionId, userIds: users.map((u) => u.userId) }];
const a = process.cwd().endsWith('/attendance');
async function flush() {
  assert.equal(
    process.env.DATABASE_URL,
    'postgresql://perf:perf@postgres:5432/gps_attendance_loadtest',
  );
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: false,
  });
  try {
    const records = a
      ? app.get(
          require('./dist/attendance-record/attendance-records.service.js')
            .AttendanceRecordsService,
        )
      : app.get(require('./dist/records/records.service.js').RecordsService);
    const db = new (require('pg').Client)({
      connectionString: process.env.DATABASE_URL,
    });
    await db.connect();
    try {
      const accepted =
        process.env.INTEGRITY_MODE === 'mock'
          ? new Set(require('/meter/accepted.json'))
          : null;
      if (accepted) {
        const { rows } = await db.query(
          "SELECT actor_id FROM audit_logs WHERE action='CHECK_IN_VALID' AND metadata->>'integrity'='valid'",
        );
        assert.equal(rows.length, accepted.size);
        assert.deepEqual(new Set(rows.map((r) => r.actor_id)), accepted);
        console.log(JSON.stringify({ integrityValid: rows.length }));
      }
      for (let pass = 1; pass <= 2; pass++) {
        let matched = 0;
        for (const { sessionId, userIds } of groups) {
          const expected = accepted
            ? userIds.filter((id) => accepted.has(id))
            : userIds;
          if (a) await records.flushSession(sessionId);
          else await records.flushSessionToDb(sessionId);
          const { rows } = await db.query(
            'SELECT user_id FROM attendance_records WHERE session_id=$1 AND status=$2',
            [sessionId, 'present'],
          );
          assert.deepEqual(
            new Set(rows.map((r) => r.user_id)),
            new Set(expected),
          );
          assert.equal(rows.length, expected.length);
          matched += rows.length;
        }
        assert.equal(matched, accepted?.size ?? users.length);
        console.log(JSON.stringify({ pass, matched }));
      }
    } finally {
      await db.end();
    }
  } finally {
    await app.close();
  }
}
flush().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
