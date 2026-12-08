import 'dotenv/config';

import Redis from 'ioredis';
import { readFileSync } from 'node:fs';

const expectedDatabase = 'gps_attendance_loadtest';
const dataPath = process.env.LOAD_DATA_PATH ?? '/perf-data/load-data.json';
const flushDelayMs = Number(process.env.LOAD_FLUSH_DELAY_MS ?? 0);

if (process.env.NODE_ENV !== 'test' || process.env.LOAD_TEST_MODE !== 'true') {
  throw new Error(
    'Scheduling an early flush is only allowed in load-test mode',
  );
}
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');

const databaseName = decodeURIComponent(
  new URL(process.env.DATABASE_URL).pathname.slice(1),
);
if (databaseName !== expectedDatabase) {
  throw new Error(
    `Refusing to alter scheduler jobs outside ${expectedDatabase}`,
  );
}
if (!Number.isSafeInteger(flushDelayMs) || flushDelayMs < 0) {
  throw new Error('LOAD_FLUSH_DELAY_MS must be a non-negative integer');
}

const fixture = JSON.parse(readFileSync(dataPath, 'utf8')) as {
  sessions?: Array<{ sessionId: number }>;
  sessionId?: number;
};
const sessionIds = fixture.sessions?.length
  ? fixture.sessions.map(({ sessionId }) => sessionId)
  : fixture.sessionId === undefined
    ? []
    : [fixture.sessionId];
if (
  sessionIds.length === 0 ||
  sessionIds.some(
    (sessionId) => !Number.isSafeInteger(sessionId) || sessionId < 1,
  )
) {
  throw new Error('Load fixture must contain valid session IDs');
}

const redis = new Redis({
  host: process.env.REDIS_HOST ?? 'localhost',
  port: Number(process.env.REDIS_PORT ?? 6379),
});

async function main(): Promise<void> {
  const jobs = await Promise.all(
    sessionIds.map(async (sessionId) => {
      const jobId = `attendance-session:flush:${sessionId}`;
      const raw = await redis.hget('scheduler:data', jobId);
      if (!raw) throw new Error(`Missing flush job for session ${sessionId}`);

      const envelope = JSON.parse(raw) as {
        type?: string;
        payload?: { sessionId?: number };
      };
      if (
        envelope.type !== 'attendance-session.flush' ||
        envelope.payload?.sessionId !== sessionId
      ) {
        throw new Error(
          `Unexpected flush job payload for session ${sessionId}`,
        );
      }

      const score = await redis.zscore('scheduler:index', jobId);
      if (score === null) {
        throw new Error(`Flush job ${jobId} is missing from scheduler index`);
      }
      await redis.zadd('scheduler:index', Date.now() + flushDelayMs, jobId);
      return { sessionId, jobId };
    }),
  );

  console.log(JSON.stringify({ scheduledFlushes: jobs }));
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await redis.quit();
  });
