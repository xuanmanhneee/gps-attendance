import 'dotenv/config';

import bcrypt from 'bcryptjs';
import { JwtService } from '@nestjs/jwt';
import { PrismaPg } from '@prisma/adapter-pg';
import Redis from 'ioredis';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { PrismaClient, Role } from '@prisma/client';
import {
  DEVICE_TRUST_CACHE_TTL_SECONDS,
  deviceBindingCacheKey,
  deviceTrustCacheKey,
  deviceTrustWarmCacheKey,
} from '../src/device-trust/device-trust-cache';
import {
  checkInDatabaseReadCountKey,
  attendanceSessionCacheKey,
  lecturerVerificationCacheKey,
} from '../src/attendance-sessions/attendance-session-cache';
import { REVIEW_RESOLUTION_WINDOW_MS } from '../src/attendance-record/attendance-review.constants';
import {
  createPostgresPoolConfig,
  parsePostgresPoolMax,
} from '../src/common/database/postgres-pool.config';

const parsePositiveInt = (name: string, fallback: number): number => {
  const raw = process.env[name];
  const value = Number(raw === undefined || raw.trim() === '' ? fallback : raw);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
};

const count = parsePositiveInt('LOAD_USERS', 1200);
const sessionCount = parsePositiveInt('LOAD_SESSIONS', 1);
const scenario = process.env.LOAD_SCENARIO ?? 'standard';
if (scenario !== 'standard' && scenario !== 'mixed') {
  throw new Error('LOAD_SCENARIO must be standard or mixed');
}
if (count % sessionCount !== 0) {
  throw new Error('LOAD_USERS must be divisible by LOAD_SESSIONS');
}
const usersPerSession = count / sessionCount;
const sessionMinutes = parsePositiveInt('LOAD_SESSION_MINUTES', 10);
const sessionRadius = parsePositiveInt(
  'LOAD_SESSION_RADIUS',
  scenario === 'mixed' ? 25 : 100,
);
const lecturerValidationRadius =
  process.env.LOAD_LECTURER_VALIDATION_RADIUS === undefined ||
  process.env.LOAD_LECTURER_VALIDATION_RADIUS.trim() === ''
    ? scenario === 'mixed'
      ? 25
      : null
    : parsePositiveInt('LOAD_LECTURER_VALIDATION_RADIUS', 25);
if (
  scenario === 'mixed' &&
  (sessionRadius < 10 ||
    sessionRadius >= 30 ||
    lecturerValidationRadius === null ||
    lecturerValidationRadius < 20)
) {
  throw new Error(
    'Mixed scenario requires radius in [10, 30) and lecturer validation radius >= 20m',
  );
}
const reviewWindowSeconds = parsePositiveInt(
  'LOAD_REVIEW_WINDOW_SECONDS',
  REVIEW_RESOLUTION_WINDOW_MS / 1000,
);
const dataPath = process.env.LOAD_DATA_PATH ?? '/perf-data/load-data.json';
const metadataPath =
  process.env.LOAD_METADATA_PATH ?? join(dirname(dataPath), 'load-meta.json');
const secret = process.env.JWT_SECRET;
if (!secret) throw new Error('JWT_SECRET is required');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');

const prisma = new PrismaClient({
  adapter: new PrismaPg(
    createPostgresPoolConfig(
      process.env.DATABASE_URL,
      parsePostgresPoolMax(
        process.env.PERF_DB_POOL_TOOL_MAX,
        'PERF_DB_POOL_TOOL_MAX',
        1,
      ),
      'gps-attendance-load-prepare',
    ),
  ),
});
const redis = new Redis({
  host: process.env.REDIS_HOST ?? 'localhost',
  port: Number(process.env.REDIS_PORT ?? 6370),
});
const redisCacheHost = process.env.REDIS_CACHE_HOST?.trim();
const redisCache = redisCacheHost
  ? new Redis({
      host: redisCacheHost,
      port: Number(process.env.REDIS_CACHE_PORT ?? 6379),
      password: process.env.REDIS_CACHE_PASSWORD || undefined,
    })
  : redis;

const codeFor = (index: number) => `LOAD${String(index).padStart(6, '0')}`;
const usernameFor = (index: number) =>
  `load-student-${String(index).padStart(6, '0')}`;
const DATABASE_WRITE_BATCH_SIZE = 1000;
const QUERY_BATCH_SIZE = 1000;
const REDIS_PIPELINE_BATCH_SIZE = 1000;

async function main(): Promise<void> {
  // Dữ liệu có prefix riêng để chạy lại script mà không nhân đôi user/account.
  let unit = await prisma.unit.findFirst({ where: { name: 'PERF_TEST_UNIT' } });
  if (!unit) {
    unit = await prisma.unit.create({
      data: { name: 'PERF_TEST_UNIT', level: 0 },
    });
  }

  await prisma.user.createMany({
    data: [
      {
        code: 'LOAD_LECTURER',
        role: Role.organizer,
        fullname: 'Performance Test Lecturer',
        unitId: unit.id,
      },
      {
        code: 'LOAD_ADMIN',
        role: Role.admin,
        fullname: 'Performance Test Admin',
        unitId: unit.id,
      },
    ],
    skipDuplicates: true,
  });
  const lecturer = await prisma.user.findUniqueOrThrow({
    where: { code: 'LOAD_LECTURER' },
  });
  const admin = await prisma.user.findUniqueOrThrow({
    where: { code: 'LOAD_ADMIN' },
  });
  const integrationApiKey =
    process.env.LOAD_INTEGRATION_API_KEY ?? 'load-test-integration-key-only';
  const integrationClient = await prisma.integrationClient.upsert({
    where: {
      apiKeyHash: createHash('sha256').update(integrationApiKey).digest('hex'),
    },
    create: {
      name: 'PERF_TEST_CLIENT',
      apiKeyHash: createHash('sha256').update(integrationApiKey).digest('hex'),
      webhookUrl: 'http://127.0.0.1:9',
      webhookSecret: 'load-test-webhook-secret',
      rateLimitPerMin: 60,
      isActive: true,
    },
    update: {
      webhookUrl: 'http://127.0.0.1:9',
      webhookSecret: 'load-test-webhook-secret',
      rateLimitPerMin: 60,
      isActive: true,
    },
  });

  for (let start = 1; start <= count; start += DATABASE_WRITE_BATCH_SIZE) {
    const end = Math.min(start + DATABASE_WRITE_BATCH_SIZE - 1, count);
    await prisma.user.createMany({
      data: Array.from({ length: end - start + 1 }, (_, offset) => {
        const index = start + offset;
        return {
          code: codeFor(index),
          role: Role.participant,
          fullname: `Performance Test Student ${index}`,
          unitId: unit.id,
        };
      }),
      skipDuplicates: true,
    });
  }

  const codes = Array.from({ length: count }, (_, index) => codeFor(index + 1));
  const students: Array<{ id: number; code: string }> = [];
  for (let start = 0; start < codes.length; start += QUERY_BATCH_SIZE) {
    const batch = await prisma.user.findMany({
      where: { code: { in: codes.slice(start, start + QUERY_BATCH_SIZE) } },
      orderBy: { code: 'asc' },
      select: { id: true, code: true },
    });
    students.push(...batch);
  }
  if (students.length !== count) {
    throw new Error(`Expected ${count} students, found ${students.length}`);
  }

  for (
    let start = 0;
    start < students.length;
    start += REDIS_PIPELINE_BATCH_SIZE
  ) {
    const trustPipeline = redisCache.pipeline();
    for (const [offset, student] of students
      .slice(start, start + REDIS_PIPELINE_BATCH_SIZE)
      .entries()) {
      const index = start + offset;
      const deviceId = `load-device-${String(index + 1).padStart(6, '0')}`;
      trustPipeline.set(
        deviceTrustCacheKey(student.id, deviceId),
        'TRUSTED',
        'EX',
        DEVICE_TRUST_CACHE_TTL_SECONDS,
      );
      trustPipeline.set(
        deviceBindingCacheKey(student.id),
        deviceId,
        'EX',
        DEVICE_TRUST_CACHE_TTL_SECONDS,
      );
      trustPipeline.set(
        deviceTrustWarmCacheKey(student.id),
        '1',
        'EX',
        DEVICE_TRUST_CACHE_TTL_SECONDS,
      );
    }
    const trustResults = await trustPipeline.exec();
    if (!trustResults || trustResults.some(([error]) => error)) {
      throw new Error('Failed to populate Redis device trust cache');
    }
  }

  const deviceIds = students.map(
    (_, index) => `load-device-${String(index + 1).padStart(6, '0')}`,
  );
  for (
    let start = 0;
    start < students.length;
    start += DATABASE_WRITE_BATCH_SIZE
  ) {
    await prisma.registeredDevice.createMany({
      data: students
        .slice(start, start + DATABASE_WRITE_BATCH_SIZE)
        .map((student, offset) => ({
          userId: student.id,
          deviceId: deviceIds[start + offset],
          platform: 'android',
          model: 'Performance test device',
          trustStatus: 'TRUSTED',
          trustedPermanentlyAt: new Date(),
        })),
      skipDuplicates: true,
    });
  }
  for (let start = 0; start < deviceIds.length; start += QUERY_BATCH_SIZE) {
    await prisma.registeredDevice.updateMany({
      where: {
        deviceId: { in: deviceIds.slice(start, start + QUERY_BATCH_SIZE) },
      },
      data: { trustStatus: 'TRUSTED', trustedPermanentlyAt: new Date() },
    });
  }

  const bcryptRounds = parsePositiveInt('LOAD_BCRYPT_ROUNDS', 4);
  const passwordHash = await bcrypt.hash('performance-test-only', bcryptRounds);
  await prisma.account.upsert({
    where: { userId: lecturer.id },
    create: {
      username: 'load-lecturer',
      passwordHash,
      userId: lecturer.id,
    },
    update: {
      username: 'load-lecturer',
      passwordHash,
      status: 'active',
      mustChangePassword: false,
    },
  });
  await prisma.account.upsert({
    where: { userId: admin.id },
    create: {
      username: 'load-admin',
      passwordHash,
      status: 'active',
      mustChangePassword: false,
      userId: admin.id,
    },
    update: {
      username: 'load-admin',
      passwordHash,
      status: 'active',
      mustChangePassword: false,
    },
  });
  for (let start = 0; start < count; start += DATABASE_WRITE_BATCH_SIZE) {
    await prisma.account.createMany({
      data: students
        .slice(start, start + DATABASE_WRITE_BATCH_SIZE)
        .map((student, offset) => ({
          username: usernameFor(start + offset + 1),
          passwordHash,
          userId: student.id,
        })),
      skipDuplicates: true,
    });
  }

  // Các phiên và roster được chuẩn bị trực tiếp để đo hot path check-in.
  const now = Date.now();
  const closeAt = new Date(now + sessionMinutes * 60_000);
  const sessions: Array<{
    sessionId: number;
    latitude: number;
    longitude: number;
    expectedUsers: number;
    closeAt: string;
    flushAt: string;
  }> = [];
  const sessionIdByUserId = new Map<number, number>();
  for (let sessionIndex = 0; sessionIndex < sessionCount; sessionIndex += 1) {
    const roster = students.slice(
      sessionIndex * usersPerSession,
      (sessionIndex + 1) * usersPerSession,
    );
    const session = await prisma.attendanceSession.create({
      data: {
        title: `PERF_TEST_${now}_${sessionIndex + 1}`,
        integrationClientId: integrationClient.id,
        externalId: `PERF_${now}_${sessionIndex + 1}`,
        latitude: 10,
        longitude: 106,
        radius: sessionRadius,
        lecturerValidationRadius,
        openAt: new Date(now - 60_000),
        closeAt,
        createdBy: lecturer.id,
      },
    });
    const sessionCacheTtlSeconds = Math.max(
      3600,
      Math.ceil(
        (closeAt.getTime() -
          Date.now() +
          reviewWindowSeconds * 1000 +
          10 * 60_000) /
          1000,
      ),
    );
    await redisCache.set(
      attendanceSessionCacheKey(session.id),
      JSON.stringify({
        ...session,
        latitude: Number(session.latitude),
        longitude: Number(session.longitude),
        radius: Number(session.radius),
        gpsAccuracyThreshold:
          session.gpsAccuracyThreshold === null
            ? null
            : Number(session.gpsAccuracyThreshold),
        lecturerValidationRadius:
          session.lecturerValidationRadius === null
            ? null
            : Number(session.lecturerValidationRadius),
        locationSource: 'MANUAL',
        geofence: {
          latitude: Number(session.latitude),
          longitude: Number(session.longitude),
          radius: Number(session.radius),
          gpsAccuracyThreshold:
            session.gpsAccuracyThreshold === null
              ? null
              : Number(session.gpsAccuracyThreshold),
          buildingId: null,
          calibrated: false,
        },
        dualAnchorEnabled: session.lecturerValidationRadius !== null,
      }),
      'EX',
      sessionCacheTtlSeconds,
    );
    await redisCache.set(
      lecturerVerificationCacheKey(session.id),
      JSON.stringify({ verifiedAt: null }),
      'EX',
      sessionCacheTtlSeconds,
    );

    const bufferKey = `attendance:buffer:${session.id}`;
    const updatedAt = new Date();
    // Durable check-in cập nhật trực tiếp attendance_records trong PostgreSQL transaction,
    // nên cần seed sẵn roster absent trong PostgreSQL trước khi chạy tải.
    for (
      let start = 0;
      start < roster.length;
      start += DATABASE_WRITE_BATCH_SIZE
    ) {
      await prisma.attendanceRecord.createMany({
        data: roster
          .slice(start, start + DATABASE_WRITE_BATCH_SIZE)
          .map((student) => ({
            sessionId: session.id,
            userId: student.id,
            status: 'absent',
          })),
        skipDuplicates: true,
      });
    }
    for (
      let start = 0;
      start < roster.length;
      start += REDIS_PIPELINE_BATCH_SIZE
    ) {
      const pipeline = redis.pipeline();
      if (start === 0) {
        pipeline.set(
          `attendance:buffer-version:${session.id}`,
          String(roster.length),
        );
        pipeline.sadd('attendance:open-buffers', String(session.id));
      }
      for (const student of roster.slice(
        start,
        start + REDIS_PIPELINE_BATCH_SIZE,
      )) {
        sessionIdByUserId.set(student.id, session.id);
        pipeline.hset(
          bufferKey,
          String(student.id),
          JSON.stringify({
            sessionId: session.id,
            userId: student.id,
            status: 'absent',
            deviceId: null,
            checkedInAt: null,
            latitude: null,
            longitude: null,
            accuracy: null,
            distanceMeters: null,
            updateBy: null,
            updatedAt,
          }),
        );
      }
      const results = await pipeline.exec();
      if (!results || results.some(([error]) => error)) {
        throw new Error(
          `Failed to populate Redis buffer for session ${session.id}`,
        );
      }
    }

    const flushId = `attendance-session:flush:${session.id}`;
    await redis.hset(
      'scheduler:data',
      flushId,
      JSON.stringify({
        id: flushId,
        type: 'attendance-session.flush',
        payload: { sessionId: session.id },
        attempts: 0,
      }),
    );
    const flushAt = new Date(closeAt.getTime() + reviewWindowSeconds * 1000);
    await redis.zadd('scheduler:index', flushAt.getTime(), flushId);
    sessions.push({
      sessionId: session.id,
      latitude: 10,
      longitude: 106,
      expectedUsers: roster.length,
      closeAt: closeAt.toISOString(),
      flushAt: flushAt.toISOString(),
    });
  }

  await redis.set(checkInDatabaseReadCountKey, '0');

  const jwt = new JwtService({
    secret,
    signOptions: {
      expiresIn: '1h',
      issuer: 'gps-attendance',
      audience: 'gps-attendance-app',
    },
  });
  const users = students.map((student, index) => {
    const assignedSessionId = sessionIdByUserId.get(student.id);
    if (assignedSessionId === undefined) {
      throw new Error(`No load-test session assigned for user ${student.id}`);
    }
    return {
      userId: student.id,
      sessionId: assignedSessionId,
      deviceId: `load-device-${String(index + 1).padStart(6, '0')}`,
      token: jwt.sign({
        sub: student.id,
        username: usernameFor(index + 1),
        role: 'participant',
      }),
    };
  });
  const fixture = {
    scenario,
    integrationClientId: integrationClient.id,
    sessionId: sessions[0].sessionId,
    sessions,
    latitude: 10,
    longitude: 106,
    radius: sessionRadius,
    lecturerValidationRadius,
    closeAt: closeAt.toISOString(),
    flushAt: sessions[sessions.length - 1].flushAt,
    lecturerToken: jwt.sign({
      sub: lecturer.id,
      username: 'load-lecturer',
      role: 'organizer',
    }),
    adminToken: jwt.sign({
      sub: admin.id,
      username: 'load-admin',
      role: 'admin',
    }),
    users,
  };
  mkdirSync(dirname(dataPath), { recursive: true });
  writeFileSync(dataPath, JSON.stringify(fixture));
  writeFileSync(
    metadataPath,
    JSON.stringify({
      sessionId: fixture.sessionId,
      latitude: fixture.latitude,
      longitude: fixture.longitude,
      lecturerToken: fixture.lecturerToken,
      adminToken: fixture.adminToken,
    }),
  );
  console.log(
    JSON.stringify({
      sessionId: fixture.sessionId,
      students: students.length,
      closeAt: fixture.closeAt,
      dataPath,
    }),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    const clients = [prisma.$disconnect(), redis.quit()];
    if (redisCache !== redis) {
      clients.push(redisCache.quit());
    }
    await Promise.all(clients);
  });
