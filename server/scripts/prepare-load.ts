import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import 'dotenv/config';

import bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { PrismaPg } from '@prisma/adapter-pg';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { loadTokens } from './load-tokens';
import { PrismaClient } from '../src/prisma/generated/client';

const parsePositiveInt = (name: string, fallback: number): number => {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
};

const count = parsePositiveInt('LOAD_USERS', 1000);
const classSize = parsePositiveInt('LOAD_CLASS_SIZE', count);
if (count % classSize !== 0)
  throw new Error('LOAD_CLASS_SIZE must divide LOAD_USERS');
const sessionMinutes = parsePositiveInt('LOAD_SESSION_MINUTES', 10);
const dataPath = process.env.LOAD_DATA_PATH ?? '/perf-data/load-data.json';
const secret = process.env.JWT_SECRET;
if (!secret) throw new Error('JWT_SECRET is required');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const codeFor = (index: number) => `LOAD${String(index).padStart(6, '0')}`;
const usernameFor = (index: number) =>
  `load-student-${String(index).padStart(6, '0')}`;

async function main(): Promise<void> {
  // Dữ liệu có prefix riêng để chạy lại script mà không nhân đôi user/account.
  let unit = await prisma.unit.findFirst({
    where: { sourceId: 1, name: 'PERF_TEST_UNIT' },
  });
  if (!unit) {
    unit = await prisma.unit.create({
      data: { name: 'PERF_TEST_UNIT', level: 0 },
    });
  }

  await prisma.user.createMany({
    data: [
      {
        code: 'LOAD_LECTURER',

        fullname: 'Performance Test Lecturer',
        unitId: unit.id,
      },
    ],
    skipDuplicates: true,
  });
  const lecturer = await prisma.user.findUniqueOrThrow({
    where: { sourceId_code: { sourceId: 1, code: 'LOAD_LECTURER' } },
  });

  for (let start = 1; start <= count; start += 250) {
    const end = Math.min(start + 249, count);
    await prisma.user.createMany({
      data: Array.from({ length: end - start + 1 }, (_, offset) => {
        const index = start + offset;
        return {
          code: codeFor(index),

          fullname: `Performance Test Student ${index}`,
          unitId: unit.id,
        };
      }),
      skipDuplicates: true,
    });
  }

  const codes = Array.from({ length: count }, (_, index) => codeFor(index + 1));
  const students = await prisma.user.findMany({
    where: { sourceId: 1, code: { in: codes } },
    orderBy: { code: 'asc' },
  });
  if (students.length !== count) {
    throw new Error(`Expected ${count} students, found ${students.length}`);
  }

  // Cost 4 giữ cho bước chuẩn bị và các bài đo check-in nhanh. Bài đo đăng nhập
  // (perf/login.js) phải đặt LOAD_BCRYPT_COST=10 để khớp production, nếu không
  // chi phí băm thấp hơn ~16 lần và kết quả đăng nhập bị đẹp giả tạo.
  const bcryptCost = Number(process.env.LOAD_BCRYPT_COST ?? 4);
  await prisma.account.upsert({
    where: { userId: lecturer.id },
    create: {
      userId: lecturer.id,
      username: 'load-lecturer',
      passwordHash: await bcrypt.hash(randomUUID(), bcryptCost),
    },
    update: {},
  });
  const passwordHash = await bcrypt.hash('performance-test-only', bcryptCost);
  for (let start = 0; start < count; start += 250) {
    await prisma.account.createMany({
      data: students.slice(start, start + 250).map((student, offset) => ({
        username: usernameFor(start + offset + 1),
        passwordHash,
        userId: student.id,
      })),
      skipDuplicates: true,
    });
    // createMany bỏ qua tài khoản đã có nên hash cũ (có thể cost khác) vẫn còn;
    // ghi đè để LOAD_BCRYPT_COST luôn có hiệu lực ở những lần chạy lại.
    await prisma.account.updateMany({
      where: {
        username: {
          in: students
            .slice(start, start + 250)
            .map((_, offset) => usernameFor(start + offset + 1)),
        },
      },
      data: { passwordHash },
    });
  }

  const groupName = `PERF_TEST_STUDENTS_${count}`;
  const group =
    (await prisma.unit.findFirst({
      where: { sourceId: 1, name: groupName },
    })) ?? (await prisma.unit.create({ data: { name: groupName, level: 0 } }));
  await prisma.user.updateMany({
    where: { sourceId: 1, code: { in: codes } },
    data: { unitId: group.id },
  });

  // Chỉ dùng khóa tạm cho tài khoản LOAD của môi trường perf.
  const devices = students.map((student, index) => {
    const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const der = pair.publicKey.export({ format: 'der', type: 'spki' });
    return {
      userId: student.id,
      deviceId: `load-device-${String(index + 1).padStart(6, '0')}`,
      platform: 'android',
      publicKey: der.toString('base64'),
      fingerprint: createHash('sha256').update(der).digest('hex'),
      privateKey: pair.privateKey
        .export({ format: 'der', type: 'pkcs8' })
        .toString('base64'),
    };
  });
  await prisma.$transaction([
    prisma.registeredDevice.updateMany({
      where: {
        userId: { in: students.map((s) => s.id) },
        deviceId: { startsWith: 'load-device-' },
        resetAt: null,
      },
      data: { resetAt: new Date(), trustStatus: 'UNVERIFIED' },
    }),
    prisma.registeredDevice.createMany({
      data: devices.map(({ privateKey: _privateKey, ...device }) => ({
        ...device,
        trustStatus: 'TRUSTED' as const,
      })),
    }),
  ]);

  const jwt = new JwtService({ secret, signOptions: { expiresIn: '1h' } });
  const tokens = await loadTokens(
    prisma,
    jwt,
    students.map((s) => s.id),
    'mobile.login',
  );
  const organizer = {
    userId: lecturer.id,
    token: (
      await loadTokens(prisma, jwt, [lecturer.id], 'dashboard.login')
    ).get(lecturer.id)!,
  };
  // Dùng đúng luồng chốt danh sách, nạp thiết bị và đặt lịch như phiên thật.
  const now = Date.now();
  const closeAt = new Date(now + sessionMinutes * 60_000);
  const classes: Array<{
    sessionId: number;
    organizer: typeof organizer;
    userIds: number[];
  }> = [];
  for (let start = 0; start < count; start += classSize) {
    let teacher = organizer;
    if (start > 0) {
      const username = 'load-lecturer-' + start;
      const code = 'LOAD_LECTURER_' + start;
      const owner = await prisma.user.upsert({
        where: { sourceId_code: { sourceId: 1, code } },
        update: {},
        create: {
          code,

          fullname: username,
          unitId: unit.id,
          account: {
            create: {
              username,
              passwordHash: await bcrypt.hash(randomUUID(), bcryptCost),
            },
          },
        },
      });
      teacher = {
        userId: owner.id,
        token: (
          await loadTokens(prisma, jwt, [owner.id], 'dashboard.login')
        ).get(owner.id)!,
      };
    }
    const response = await fetch(
      `${process.env.API_URL ?? 'http://localhost:3000'}/v2/attendance-sessions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${teacher.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: start ? `PERF_TEST_${now}_${start}` : `PERF_TEST_${now}`,
          latitude: 10,
          longitude: 106,
          radius: 100,
          openAt: new Date(now - 60_000),
          closeAt,
          participantCriteria:
            classSize < count
              ? {
                  codeFilter: {
                    include: codes.slice(start, start + classSize),
                  },
                }
              : {
                  unitFilter: { include: [group.id], exclude: [] },
                },
        }),
      },
    );
    if (!response.ok)
      throw new Error(`Cannot create load session (HTTP ${response.status})`);
    const { data: session } = (await response.json()) as {
      data: { id: number };
    };
    classes.push({
      sessionId: session.id,
      organizer: teacher,
      userIds: students.slice(start, start + classSize).map((s) => s.id),
    });
  }
  const initializationMs = Date.now() - now;
  const fixture = {
    apiVersion: 2,
    sessionId: classes[0].sessionId,
    classes,
    latitude: 10,
    longitude: 106,
    closeAt: closeAt.toISOString(),
    organizer,
    users: students.map((student, index) => ({
      userId: student.id,
      deviceId: devices[index].deviceId,
      publicKey: devices[index].publicKey,
      privateKey: devices[index].privateKey,
      token: tokens.get(student.id)!,
    })),
  };
  mkdirSync(dirname(dataPath), { recursive: true });
  writeFileSync(dataPath, JSON.stringify(fixture));
  console.log(
    JSON.stringify({
      sessionId: fixture.sessionId,
      classes: classes.length,
      students: students.length,
      initializationMs,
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
    await prisma.$disconnect();
  });
