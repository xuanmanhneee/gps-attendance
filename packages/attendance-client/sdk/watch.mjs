import { execFileSync } from 'node:child_process';

execFileSync(process.execPath, [process.env.npm_execpath, 'build'], {
  stdio: 'inherit',
});
