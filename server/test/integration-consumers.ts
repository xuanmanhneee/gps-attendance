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
const run = promisify(execFile);
export async function verifyConsumers(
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
