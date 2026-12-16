import { appendFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';

export async function pruneLogs(directory: string, now: Date) {
  const cutoff = new Date(now.getTime() - 13 * 86400000)
    .toISOString()
    .slice(0, 10);
  for (const name of await readdir(directory)) {
    if (
      /^requests-\d{4}-\d{2}-\d{2}\.jsonl$/.test(name) &&
      name.slice(9, 19) < cutoff
    ) {
      await unlink(join(directory, name));
    }
  }
}

let lastDay = '';
export async function writeRequest(entry: object) {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const directory = join(process.cwd(), 'logs');
  if (day !== lastDay) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    lastDay = day;
    void pruneLogs(directory, now).catch(() =>
      console.error('Log cleanup failed'),
    );
  }
  await appendFile(
    join(directory, 'requests-' + day + '.jsonl'),
    JSON.stringify({ time: now, ...entry }) + '\n',
    { mode: 0o600 },
  );
}
