import assert from 'node:assert/strict';
import { execFileSync, execSync } from 'node:child_process';
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cwd = mkdtempSync(join(tmpdir(), 'attendance-sdk-'));
const options = { cwd, stdio: 'inherit' };
const node = (...args) => execFileSync(process.execPath, args, options);
const write = (name, text) => writeFileSync(join(cwd, name), text);
try {
  const archives = readdirSync('dist').filter((name) => name.endsWith('.tgz'));
  assert.equal(archives.length, 1);
  copyFileSync(join('dist', archives[0]), join(cwd, 'sdk.tgz'));
  write('package.json', '{"private":true,"type":"module"}');
  execSync(
    'npm install --offline --ignore-scripts --no-audit --no-fund ./sdk.tgz',
    options,
  );
  for (const name of ['hrm.mjs', 'lms.ts'])
    copyFileSync(join('sdk/examples', name), join(cwd, name));
  write(
    'sample.mjs',
    "import assert from 'node:assert/strict';\nimport {hrm} from './hrm.mjs';\nimport {classroom} from './lms.ts';\nconst seen=[];\nconst config={baseUrl:'https://example.invalid',apiKey:'0'.repeat(64),fetch:async(url,request)=>{seen.push(JSON.parse(request.headers['X-Attendance-Delegation']));return Response.json({success:true,data:{}})}};\nawait hrm(config,{code:'U',unitCode:'D'}).report(['S']);\nawait classroom(config,{code:'A',teacher:false,assigned:['S']}).read('S');\nassert.equal(seen[0].grants[0].unitId,'D');assert.deepEqual(seen[1].grants,[{permission:'session.read',scope:'assigned',sessionId:'S'}]);\n",
  );
  node('--experimental-strip-types', 'sample.mjs');
  if (process.env.SDK_TEST_DENO === '1')
    execFileSync(
      'deno',
      [
        'run',
        '--cached-only',
        '--node-modules-dir=manual',
        '--allow-read=.',
        'sample.mjs',
      ],
      options,
    );
  const installed = createRequire(join(cwd, 'package.json'));
  assert.throws(() => installed.resolve('expo'), { code: 'MODULE_NOT_FOUND' });
  const server = installed('@gps-attendance/sdk/server');
  assert.equal(typeof server.createHttpClient, 'function');
  const root = join(cwd, 'node_modules/@gps-attendance/sdk');
  const files = readdirSync(root, { recursive: true });
  assert(files.includes('expo-module.config.json'));
  assert.equal(
    files.filter((file) => file.endsWith('AttendanceKeyModule.kt')).length,
    1,
  );
  for (const file of files) {
    assert.doesNotMatch(file, /(^|[\\/])(test|node_modules|\.env.*)([\\/]|$)/);
    if (file.endsWith('.d.ts'))
      assert.doesNotMatch(
        readFileSync(join(root, file), 'utf8'),
        /\b(role|roles|userrole|accountrole)\b/i,
        file,
      );
    if (/\.(ts|js|json)$/.test(file)) {
      assert.doesNotMatch(
        readFileSync(join(root, file), 'utf8'),
        /workspace:|@gps-attendance\/(shared|attendance-client)/,
      );
    }
  }

  write(
    'consumer.ts',
    `
    import { createAttendanceClient, type AttendancePlatformAdapters } from '@gps-attendance/sdk/core';
    import { createHttpClient, type Delegation, type PermissionGrant } from '@gps-attendance/sdk/server';
    import type { getAttendanceKey } from '@gps-attendance/sdk/mobile';
    declare const platform: AttendancePlatformAdapters;
    const client = createAttendanceClient(createHttpClient('https://example.invalid'), platform);
    const key: ReturnType<typeof getAttendanceKey>['publicKey'] = async () => 'test';
    client.checkIn(7);
    const read: Delegation = { subject: 'U01', grants: [
      { permission: 'session.read', scope: 'assigned', sessionId: 'S01' },
    ] };
    // @ts-expect-error assigned requires a session
    const missing: PermissionGrant = { permission: 'session.read', scope: 'assigned' };
    // @ts-expect-error check-in is personal
    const broad: PermissionGrant = { permission: 'attendance.checkin', scope: 'all' };
    // @ts-expect-error machine permissions cannot be delegated
    const sync: PermissionGrant = { permission: 'integration.users.sync', scope: 'all' };
  `,
  );
  node(
    createRequire(import.meta.url).resolve('typescript/bin/tsc'),
    '--strict',
    '--noEmit',
    '--module',
    'NodeNext',
    'consumer.ts',
  );

  if (process.env.SDK_TEST_DENO === '1') {
    const mobile = join(process.cwd(), '../../client/mobile-client');
    write(
      'tsconfig.mobile.json',
      JSON.stringify({
        extends: join(mobile, 'tsconfig.json'),
        compilerOptions: {
          paths: {
            '@/*': [join(mobile, 'src/*')],
            '@/assets/*': [join(mobile, 'assets/*')],
            '@gps-attendance/attendance-client': [
              join(root, 'attendance-client/sdk/core.d.ts'),
            ],
          },
          typeRoots: [join(process.cwd(), '../../node_modules/@types')],
        },
      }),
    );
    node(
      createRequire(import.meta.url).resolve('typescript/bin/tsc'),
      '--noEmit',
      '-p',
      'tsconfig.mobile.json',
    );
  }

  // Chạy cùng fixture trên bản cài, chỉ thay đường import của workspace.
  const tests = readdirSync('test').filter((name) => name.endsWith('.test.ts'));
  assert(tests.length > 0);
  for (const name of tests) {
    write(
      name,
      readFileSync(join('test', name), 'utf8')
        .replaceAll("'../sdk/server'", "'@gps-attendance/sdk/server'")
        .replaceAll("'../sdk/partner-mobile'", "'@gps-attendance/sdk/core'")
        .replaceAll("'@gps-attendance/shared'", "'@gps-attendance/sdk/core'")
        .replace(/'\.\.\/src(\/index)?'/g, "'@gps-attendance/sdk/core'"),
    );
  }
  node('--experimental-strip-types', '--test', ...tests);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
