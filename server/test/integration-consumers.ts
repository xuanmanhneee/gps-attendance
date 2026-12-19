import { exec, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  cpSync,
  copyFileSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import type { PrismaClient } from '../src/prisma/generated/client';
const run = promisify(execFile);

// Hai fixture dùng cùng mã demo nhưng kiểm tra quyền khởi tạo độc lập.
const demoUsers = {
  code: {
    in: [
      'ADMIN',
      'SV-REGISTER',
      ...Array.from({ length: 3 }, (_, i) => `GV00${i + 1}`),
      ...Array.from(
        { length: 20 },
        (_, i) => `SV${String(i + 1).padStart(3, '0')}`,
      ),
    ],
  },
};

const demoUnits = {
  externalId: {
    in: [
      'DLU',
      'CNTT',
      'QTKD',
      'NN',
      'CNTT-K47',
      'CNTT-K48',
      'QTKD-K47',
      'NN-K47',
    ],
  },
};

export async function clearDemoFixture(db: PrismaClient) {
  await db.$transaction([
    db.attendanceSession.deleteMany({ where: { creator: demoUsers } }),
    db.tag.deleteMany({ where: { owner: demoUsers } }),
    db.user.deleteMany({ where: demoUsers }),
    db.unit.deleteMany({ where: demoUnits }),
  ]);
}

export async function expectEmptyDemoFixture(db: PrismaClient) {
  expect(await db.user.count({ where: demoUsers })).toBe(0);
  expect(await db.unit.count({ where: demoUnits })).toBe(0);
}

export async function verifyConsumers(
  db: PrismaClient,
  url: string,
  key: string,
  input: unknown,
) {
  const cwd = mkdtempSync(join(tmpdir(), 'attendance-perm-'));
  try {
    const sdk = resolve(__dirname, '../../packages/attendance-client');
    const archives = readdirSync(join(sdk, 'dist')).filter((file) =>
      file.endsWith('.tgz'),
    );
    expect(archives).toHaveLength(1);
    copyFileSync(join(sdk, 'dist', archives[0]), join(cwd, 'sdk.tgz'));
    writeFileSync(
      join(cwd, 'package.json'),
      '{"private":true,"type":"module"}',
    );
    await promisify(exec)(
      'npm install --offline --no-audit --no-fund --ignore-scripts ./sdk.tgz',
      { cwd },
    );
    for (const file of ['hrm.mjs', 'lms.ts', 'verify.mjs'])
      copyFileSync(join(sdk, 'sdk/examples', file), join(cwd, file));
    const lms = process.env.SDK_LMS_DIR;
    if (lms)
      cpSync(join(lms, 'src'), join(cwd, 'src'), {
        recursive: true,
        filter: (path) => !path.endsWith('.test.ts'),
      });
    const env = {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      HOME: process.env.HOME,
      USERPROFILE: process.env.USERPROFILE,
      LOCALAPPDATA: process.env.LOCALAPPDATA,
      TEMP: process.env.TEMP,
      SDK_FIXTURE: JSON.stringify({ url, key, input, mappers: !!lms }),
    };
    await run(process.execPath, ['--experimental-strip-types', 'verify.mjs'], {
      cwd,
      env,
    });
    await run(
      'deno',
      [
        'run',
        '--cached-only',
        '--node-modules-dir=manual',
        '--allow-read=.',
        '--allow-env=SDK_FIXTURE',
        '--allow-net=127.0.0.1',
        'verify.mjs',
      ],
      { cwd, env },
    );
    if (lms) await clearDemoFixture(db);
    const registration = resolve(
      __dirname,
      '../../demo/lms/src/http/registration.e2e.ts',
    );
    const result = await run(
      'deno',
      [
        'run',
        '--cached-only',
        '--allow-env=SDK_FIXTURE',
        '--allow-net=127.0.0.1',
        registration,
      ],
      { cwd, env },
    );
    return JSON.parse(result.stdout.trim()) as {
      code: string;
      userId: number;
      grants: unknown[];
    }[];
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
