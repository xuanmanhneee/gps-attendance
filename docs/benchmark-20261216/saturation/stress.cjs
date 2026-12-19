const { users, db, run, request, agent, readRecords } = require('/load.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { setTimeout: wait } = require('node:timers/promises');
const [side, profile] = process.argv.slice(2);
const now = () => Number(fs.readFileSync('/proc/uptime', 'utf8').split(' ')[0]);
const round = (x) => +x.toFixed(3);
const services = [
  'api',
  'postgres',
  'redis',
  ...{ a: ['worker'], b: [], c: ['lms'] }[side],
];
function measure(start, end) {
  const cpu = {},
    trace = [];
  for (const svc of services) {
    const rows = fs
      .readFileSync('/meter/' + svc, 'utf8')
      .trim()
      .split('\n')
      .map((l) => l.split(' ').map(Number))
      .filter((r) => r.length === 3);
    assert(
      rows.length >= 2 && rows[0][0] <= start && rows.at(-1)[0] >= end,
      svc + ' missing samples',
    );
    const near = (t) =>
      rows.reduce((best, r) =>
        Math.abs(r[0] - t) < Math.abs(best[0] - t) ? r : best,
      );
    cpu[svc] = round((near(end)[1] - near(start)[1]) / 1e6);
    trace.push(near);
  }
  const ram = [];
  for (let t = start; t <= end; t += 0.25)
    ram.push(trace.reduce((n, near) => n + near(t)[2] / 1048576, 0));
  return {
    cpu,
    seconds: round(end - start),
    coreSeconds: round(Object.values(cpu).reduce((a, b) => a + b)),
    peakMiB: round(Math.max(...ram)),
    meanMiB: round(ram.reduce((a, b) => a + b) / ram.length),
  };
}
const accepted = new Set();
async function batch(group, rate) {
  const times = [],
    counts = {},
    lags = [];
  const begin = performance.now();
  let last = 0,
    active = 0,
    peak = 0;
  await Promise.all(
    group.map(async (u, i) => {
      const goal = rate ? (1000 * i) / rate : 0;
      if (rate) await wait(Math.max(0, goal + begin - performance.now()));
      const start = performance.now();
      last = start - begin;
      lags.push(last - goal);
      peak = Math.max(peak, ++active);
      const result = await run(u, false).catch((e) => {
        if (e.code === 'ERR_ASSERTION') throw e;
        return e.code || e.message;
      });
      active--;
      counts[result] = (counts[result] || 0) + 1;
      if (result === 'OK') {
        accepted.add(u.userId);
        times.push(performance.now() - start);
      }
    }),
  );
  const duration = (performance.now() - begin) / 1000;
  const pct = (arr, q) =>
    arr.length
      ? round(arr.sort((a, b) => a - b)[Math.ceil(q * arr.length) - 1])
      : null;
  const out = {
    side,
    profile,
    n: group.length,
    rate,
    counts,
    peak,
    spreadMs: round(last),
    lag95: pct(lags, 0.95),
    wall: round(duration),
    okSec: round(times.length / duration),
    p50: pct(times, 0.5),
    p95: pct(times, 0.95),
    p99: pct(times, 0.99),
  };
  console.log(JSON.stringify(out));
  assert.equal(
    Object.values(counts).reduce((x, y) => x + y),
    group.length,
  );
  return out;
}
async function main() {
  if (
    [
      'classes',
      'busy',
      'peak',
      'nat',
      'integrity',
      'capacity',
      'deadline',
      'control',
      'retry',
      'analytics',
    ].includes(profile)
  ) {
    await wait(750);
    const start = now();
    await require('./classes.cjs')(profile);
    const end = now();
    await wait(750);
    console.log(JSON.stringify(measure(start, end)));
    return;
  }
  assert.equal(users.length, 10000);
  if (side === 'c') {
    let i = 0;
    await Promise.all(
      Array.from({ length: 24 }, async () => {
        while (i < users.length) {
          const index = i++;
          const res = await request(users[index], 'user/auth/login', {
            username: 'load' + String(index + 1).padStart(6, '0'),
            password: 'demo123',
          });
          assert(res.json?.data?.accessToken, 'login ' + res.status);
          users[index].token = res.json.data.accessToken;
        }
      }),
    );
    assert.equal(new Set(users.map((u) => u.token)).size, 10000);
    console.log('LMS login 10000 OK');
  }
  await wait(1500);
  const schedule = {
    ramp: [
      [1000, 100],
      [1500, 250],
      [2000, 400],
      [2500, 625],
      [3000, 1000],
    ],
    high: [
      [1000, 250],
      [2500, 1000],
      [3000, 1500],
      [3500, 2200],
    ],
    lower: [[10000, side === 'b' ? 210 : 400]],
    mid: [[10000, side === 'b' ? 250 : 625]],
    edge: [[10000, side === 'b' ? 325 : 1000]],
    minute: [[10000, 10000 / 60]],
    burst: [[10000, 0]],
  }[profile];
  let offset = 0;
  for (const [n, rate] of schedule) {
    const start = now();
    const result = await batch(users.slice(offset, offset + n), rate);
    offset += n;
    const finish = now();
    await wait(2000);
    const pending = async () =>
      (await db.zcard('attendance:attempts:pending-index')) +
      (await db.zcard('attendance:attempts:queue'));
    while ((await pending()) && now() - finish < 90) await wait(250);
    const end = now();
    const queued = await pending();
    await wait(750);
    const metrics = measure(start, end);
    const ok = result.counts.OK || 0;
    const records = await readRecords();
    const present = new Set(
      records.filter((r) => r.status === 'present').map((r) => r.userId),
    );
    const missing = [...accepted].filter((id) => !present.has(id)).length;
    const extra = [...present].filter((id) => !accepted.has(id)).length;
    console.log(
      JSON.stringify({
        side,
        profile,
        n,
        rate,
        ...metrics,
        cpu1k: ok ? round((metrics.coreSeconds * 1000) / ok) : null,
        gibSec1k: ok
          ? round((metrics.meanMiB * metrics.seconds * 1000) / (1024 * ok))
          : null,
        drain: round(end - finish),
        queued,
        accepted: accepted.size,
        present: present.size,
        missing,
        extra,
      }),
    );
    assert.equal(records.length, users.length);
    assert.deepEqual(
      new Set(records.map((r) => r.userId)),
      new Set(users.map((u) => u.userId)),
    );
    if (!ok) throw Error('No valid check-in');
  }
  assert.equal(offset, users.length);
}
main().finally(() => {
  agent.destroy();
  db.disconnect();
});
