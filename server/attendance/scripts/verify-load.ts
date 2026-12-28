import 'dotenv/config';

import { PrismaPg } from '@prisma/adapter-pg';
import Redis from 'ioredis';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { PrismaClient } from '@prisma/client';
import { checkInDatabaseReadCountKey } from '../src/attendance-sessions/attendance-session-cache';
import {
  createPostgresPoolConfig,
  parsePostgresPoolMax,
} from '../src/common/database/postgres-pool.config';

const dataPath = process.env.LOAD_DATA_PATH ?? '/perf-data/load-data.json';
const phase = process.env.VERIFY_PHASE ?? 'before-flush';
const VERIFY_TIMEOUT_MS = Number(process.env.VERIFY_TIMEOUT_MS ?? 180_000);
if (phase !== 'before-flush' && phase !== 'after-flush') {
  throw new Error('VERIFY_PHASE must be before-flush or after-flush');
}
if (!Number.isSafeInteger(VERIFY_TIMEOUT_MS) || VERIFY_TIMEOUT_MS < 1) {
  throw new Error('VERIFY_TIMEOUT_MS must be a positive integer');
}
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');

const fixture = JSON.parse(readFileSync(dataPath, 'utf8')) as {
  scenario?: string;
  sessionId: number;
  integrationClientId?: number;
  sessions?: Array<{ sessionId: number; expectedUsers: number }>;
  users: Array<{ userId: number; sessionId?: number }>;
};
const scenario = process.env.VERIFY_SCENARIO || fixture.scenario || 'standard';
if (scenario !== 'standard' && scenario !== 'mixed') {
  throw new Error('VERIFY_SCENARIO must be standard or mixed');
}
const sessions = fixture.sessions?.length
  ? fixture.sessions
  : [{ sessionId: fixture.sessionId, expectedUsers: fixture.users.length }];
const expectedUsers = fixture.users.length;
const parseExpectedCount = (name: string, fallback: number): number => {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0 || value > expectedUsers) {
    throw new Error(
      `${name} must be an integer between 0 and ${expectedUsers}`,
    );
  }
  return value;
};
const expectedRequests = parseExpectedCount(
  'VERIFY_EXPECTED_ATTEMPTS',
  expectedUsers,
);
const expectedPresent = parseExpectedCount(
  'VERIFY_EXPECTED_PRESENT',
  expectedUsers,
);
if (expectedPresent > expectedRequests) {
  throw new Error('VERIFY_EXPECTED_PRESENT cannot exceed expected attempts');
}
if (scenario === 'mixed' && process.env.VERIFY_EXPECTED_ATTEMPTS) {
  throw new Error(
    'Expected-count overrides are only supported for standard runs',
  );
}
const validUsers = Math.floor(expectedUsers * 0.75);
const reviewUsers = Math.floor(expectedUsers * 0.15);
const rejectedUsers = expectedUsers - validUsers - reviewUsers;
const approvedReviews = Math.floor(reviewUsers / 3);
const expectedAttempts =
  scenario === 'mixed' ? expectedUsers + rejectedUsers * 3 : expectedRequests;
if (scenario === 'mixed' && sessions.length !== 1) {
  throw new Error('Mixed verification requires exactly one test session');
}
const prisma = new PrismaClient({
  adapter: new PrismaPg(
    createPostgresPoolConfig(
      process.env.DATABASE_URL,
      parsePostgresPoolMax(
        process.env.PERF_DB_POOL_TOOL_MAX,
        'PERF_DB_POOL_TOOL_MAX',
        1,
      ),
      'gps-attendance-load-verify',
    ),
  ),
});
const redis = new Redis({
  host: process.env.REDIS_HOST ?? 'localhost',
  port: Number(process.env.REDIS_PORT ?? 6370),
});

async function main(): Promise<void> {
  const deadline = Date.now() + VERIFY_TIMEOUT_MS;
  let pendingAttempts = -1;
  let queuedAttempts = -1;
  let persistedAttempts = 0;
  let outboxPending = 0;
  let outboxProcessing = 0;
  let outboxProcessed = 0;
  let outboxFailed = 0;
  let finalizedSessionCount = 0;
  let webhookDeliveryCount = 0;
  let webhookRecordCount = 0;
  const checkInDatabaseReads = Number(
    (await redis.get(checkInDatabaseReadCountKey)) ?? '0',
  );
  if (!Number.isSafeInteger(checkInDatabaseReads) || checkInDatabaseReads < 0) {
    throw new Error('Invalid check-in database-read counter');
  }
  let sessionResults: Array<{
    sessionId: number;
    expectedUsers: number;
    buffered: Record<string, string>;
    persisted: Array<{ userId: number; status: string }>;
    persistedAttempts: number;
    attemptResults: Record<string, number>;
    historyEvents: number;
    auditLogs: number;
    integrityChecks: number;
    finalized: boolean;
    webhookDeliveries: number;
    webhookRecordCount: number;
  }> = [];
  while (Date.now() < deadline) {
    [pendingAttempts, queuedAttempts] = await Promise.all([
      redis.zcard('attendance:attempts:pending-index'),
      redis.zcard('attendance:attempts:queue'),
    ]);
    sessionResults = await Promise.all(
      sessions.map(async ({ sessionId, expectedUsers }) => {
        const [buffered, persisted, attemptGroups, persistedSession, webhooks] =
          await Promise.all([
            redis.hgetall(`attendance:buffer:${sessionId}`),
            prisma.attendanceRecord.findMany({
              where: { sessionId },
              select: { userId: true, status: true },
            }),
            prisma.attendanceAttempt.groupBy({
              by: ['result'],
              where: { sessionId },
              _count: { _all: true },
            }),
            prisma.attendanceSession.findUnique({
              where: { id: sessionId },
              select: { finalizedAt: true },
            }),
            prisma.webhookDelivery.findMany({
              where: { sessionId },
              select: { payload: true },
            }),
          ]);
        const attemptResults: Record<string, number> = {};
        for (const group of attemptGroups) {
          attemptResults[group.result ?? 'null'] = group._count._all;
        }
        const webhookPayload = webhooks[0]?.payload as
          { data?: { records?: unknown[] } } | undefined;
        return {
          sessionId,
          expectedUsers,
          buffered,
          persisted,
          persistedAttempts: Object.values(attemptResults).reduce(
            (total, count) => total + count,
            0,
          ),
          attemptResults,
          historyEvents: 0,
          auditLogs: 0,
          integrityChecks: 0,
          finalized: Boolean(persistedSession?.finalizedAt),
          webhookDeliveries: webhooks.length,
          webhookRecordCount: webhookPayload?.data?.records?.length ?? 0,
        };
      }),
    );
    persistedAttempts = sessionResults.reduce(
      (total, result) => total + result.persistedAttempts,
      0,
    );
    const bufferedCount = sessionResults.reduce(
      (total, result) => total + Object.keys(result.buffered).length,
      0,
    );
    const persistedCount = sessionResults.reduce(
      (total, result) => total + result.persisted.length,
      0,
    );
    finalizedSessionCount = sessionResults.filter(
      (result) => result.finalized,
    ).length;
    webhookDeliveryCount = sessionResults.reduce(
      (total, result) => total + result.webhookDeliveries,
      0,
    );
    webhookRecordCount = sessionResults.reduce(
      (total, result) => total + result.webhookRecordCount,
      0,
    );
    const [
      pendingCount,
      processingCount,
      processedCount,
      failedCount,
    ] = await Promise.all([
      prisma.attendanceCheckInOutbox.count({ where: { status: 'pending' } }),
      prisma.attendanceCheckInOutbox.count({ where: { status: 'processing' } }),
      prisma.attendanceCheckInOutbox.count({ where: { status: 'processed' } }),
      prisma.attendanceCheckInOutbox.count({ where: { status: 'failed' } }),
    ]);
    outboxPending = pendingCount;
    outboxProcessing = processingCount;
    outboxProcessed = processedCount;
    outboxFailed = failedCount;
    if (
      pendingAttempts === 0 &&
      queuedAttempts === 0 &&
      outboxPending === 0 &&
      outboxProcessing === 0 &&
      persistedAttempts === expectedAttempts &&
      (phase !== 'after-flush' ||
        (bufferedCount === 0 &&
          persistedCount === expectedUsers &&
          finalizedSessionCount === sessions.length &&
          webhookDeliveryCount === sessions.length &&
          webhookRecordCount === expectedUsers))
    ) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  for (const result of sessionResults) {
    const [historyEvents, auditLogs, integrityChecks] = await Promise.all([
      prisma.attendanceHistoryEvent.count({
        where: { sessionId: result.sessionId },
      }),
      prisma.auditLog.count({
        where: {
          entityType: 'attendance_check_in',
          entityId: String(result.sessionId),
        },
      }),
      prisma.deviceIntegrityCheck.count({
        where: { sessionId: result.sessionId },
      }),
    ]);
    result.historyEvents = historyEvents;
    result.auditLogs = auditLogs;
    result.integrityChecks = integrityChecks;
  }

  const bufferRecords = sessionResults
    .flatMap((result) => Object.values(result.buffered))
    .map((raw) => JSON.parse(raw) as { status: string });
  const persistedRecords = sessionResults.flatMap((result) => result.persisted);
  const attemptResults: Record<string, number> = {};
  for (const result of sessionResults) {
    for (const [status, count] of Object.entries(result.attemptResults)) {
      attemptResults[status] = (attemptResults[status] ?? 0) + count;
    }
  }
  const duplicateRecords =
    persistedRecords.length -
    new Set(
      sessionResults.flatMap((result) =>
        result.persisted.map(
          (record) => `${result.sessionId}:${record.userId}`,
        ),
      ),
    ).size;
  const counts = {
    sessionId: fixture.sessionId,
    sessionIds: sessions.map((session) => session.sessionId),
    phase,
    scenario,
    expected: expectedUsers,
    expectedRequests,
    expectedPresent,
    expectedAttempts,
    buffer: bufferRecords.length,
    bufferPresent: bufferRecords.filter((record) => record.status === 'present')
      .length,
    bufferAbsent: bufferRecords.filter((record) => record.status === 'absent')
      .length,
    postgres: persistedRecords.length,
    postgresPresent: persistedRecords.filter(
      (record) => record.status === 'present',
    ).length,
    postgresAbsent: persistedRecords.filter(
      (record) => record.status === 'absent',
    ).length,
    attemptResults,
    duplicateRecords,
    pendingAttempts,
    queuedAttempts,
    outboxPending,
    outboxProcessing,
    outboxProcessed,
    outboxFailed,
    persistedAttempts,
    historyEvents: sessionResults.reduce(
      (total, result) => total + result.historyEvents,
      0,
    ),
    auditLogs: sessionResults.reduce(
      (total, result) => total + result.auditLogs,
      0,
    ),
    integrityChecks: sessionResults.reduce(
      (total, result) => total + result.integrityChecks,
      0,
    ),
    finalizedSessions: finalizedSessionCount,
    webhookDeliveries: webhookDeliveryCount,
    webhookRecordCount,
    checkInDatabaseReads,
  };
  console.log(JSON.stringify(counts));
  const reportPath = process.env.VERIFY_REPORT_PATH;
  if (reportPath) {
    mkdirSync(dirname(reportPath), { recursive: true });
    writeFileSync(reportPath, `${JSON.stringify(counts, null, 2)}\n`);
  }

  if (
    pendingAttempts !== 0 ||
    queuedAttempts !== 0 ||
    outboxPending !== 0 ||
    outboxProcessing !== 0 ||
    outboxFailed !== 0 ||
    persistedAttempts !== expectedAttempts
  ) {
    throw new Error(
      'Asynchronous check-in evidence or durable outbox did not drain completely',
    );
  }
  if (duplicateRecords !== 0) {
    throw new Error('Duplicate attendance records were persisted');
  }
  if (checkInDatabaseReads !== 0) {
    throw new Error(
      `Expected zero PostgreSQL read fallbacks from check-in; observed ${checkInDatabaseReads}`,
    );
  }
  if (
    (phase === 'before-flush' &&
      (finalizedSessionCount !== 0 || webhookDeliveryCount !== 0)) ||
    (phase === 'after-flush' &&
      (finalizedSessionCount !== sessions.length ||
        webhookDeliveryCount !== sessions.length ||
        webhookRecordCount !== expectedUsers))
  ) {
    throw new Error(
      'Integration finalization outbox does not match the roster',
    );
  }

  if (scenario === 'mixed') {
    const expectedAttemptResults = {
      APPROVED: validUsers + approvedReviews,
      REVIEW: reviewUsers - approvedReviews,
      REJECTED: rejectedUsers * 4,
    };
    const attemptResultsMatch = Object.entries(expectedAttemptResults).every(
      ([status, count]) => counts.attemptResults[status] === count,
    );
    if (
      !attemptResultsMatch ||
      counts.historyEvents !== expectedAttempts * 2 + approvedReviews ||
      counts.auditLogs !== expectedAttempts * 2 ||
      counts.integrityChecks !== expectedUsers + rejectedUsers * 2
    ) {
      throw new Error(
        'Mixed scenario evidence counts do not match expectations',
      );
    }

    if (phase === 'before-flush') {
      const expectedPresent = validUsers + approvedReviews;
      if (
        counts.buffer !== expectedUsers ||
        counts.bufferPresent !== validUsers ||
        counts.bufferAbsent !== expectedUsers - validUsers ||
        counts.postgres !== expectedUsers ||
        counts.postgresPresent !== expectedPresent ||
        counts.postgresAbsent !== expectedUsers - expectedPresent
      ) {
        throw new Error('Mixed before-flush records do not match expectations');
      }
    } else {
      const expectedPresent = validUsers + approvedReviews;
      if (
        counts.buffer !== 0 ||
        counts.postgres !== expectedUsers ||
        counts.postgresPresent !== expectedPresent ||
        counts.postgresAbsent !== expectedUsers - expectedPresent
      ) {
        throw new Error('Mixed post-flush records do not match expectations');
      }
    }
  } else if (
    counts.historyEvents !== expectedAttempts * 2 ||
    counts.auditLogs !== expectedAttempts * 2 ||
    counts.integrityChecks !== expectedAttempts
  ) {
    throw new Error(
      'Asynchronous check-in evidence did not persist completely',
    );
  }

  if (scenario === 'standard' && phase === 'before-flush') {
    if (
      counts.buffer !== expectedUsers ||
      counts.bufferPresent !== expectedPresent ||
      counts.bufferAbsent !== expectedUsers - expectedPresent ||
      counts.postgres !== expectedUsers ||
      counts.postgresPresent !== expectedPresent ||
      counts.postgresAbsent !== expectedUsers - expectedPresent
    ) {
      throw new Error('Check-in result does not match the expected roster');
    }
  } else if (
    scenario === 'standard' &&
    (counts.buffer !== 0 ||
      counts.postgres !== expectedUsers ||
      counts.postgresPresent !== expectedPresent ||
      counts.postgresAbsent !== expectedUsers - expectedPresent)
  ) {
    throw new Error(
      'PostgreSQL flush result does not match the expected roster',
    );
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.all([prisma.$disconnect(), redis.quit()]);
  });
