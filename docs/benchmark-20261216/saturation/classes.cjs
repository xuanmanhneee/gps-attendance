const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const { apiPrefix, users, request, run, readRecords, db } = require('/load.cjs');
const { classes } = require('/perf-data/load-data.json');

module.exports = async function classesLoad(profile) {
  const integrity = [
    'nat',
    'integrity',
    'capacity',
    'deadline',
    'control',
    'retry',
    'analytics',
  ].includes(profile);
  const loginPercent = integrity ? 100 : profile === 'classes' ? 10 : 30;
  assert.equal(users.length, 3000);
  assert.equal(classes.length, 60);
  assert.equal(new Set(classes.map((c) => c.organizer.userId)).size, 60);
  assert.deepEqual(
    classes.flatMap((c) => c.userIds),
    users.map((u) => u.userId),
  );
  const samples = {
    login: [],
    current: [],
    checkIn: [],
    journey: [],
    roster: [],
  };
  const errors = {};
  const accepted = new Set();
  const attempts = new Map();
  let client;
  if (profile === 'analytics') samples.analytics = [];
  if (['retry', 'control', 'analytics'].includes(profile)) {
    client = require('/app/packages/shared/dist').createHttpClient(
      'http://api:3000',
    );
    const send = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
      const { username } = JSON.parse(options.body);
      attempts.set(username, (attempts.get(username) || 0) + 1);
      const response = await send(url, options);
      if (profile === 'control' && response.status === 503) {
        // Đối chứng cùng client và máy chủ, chỉ ẩn tín hiệu thử lại.
        const headers = new Headers(response.headers);
        headers.delete('Retry-After');
        return new Response(response.body, {
          status: response.status,
          headers,
        });
      }
      return response;
    };
  }
  let withinMinute = 0;
  let loginsWithinMinute = 0;
  async function timed(name, action) {
    const start = performance.now();
    try {
      const result = await action();
      samples[name].push(performance.now() - start);
      return result;
    } catch (e) {
      const key = name + '-' + (e.code || e.message);
      errors[key] = (errors[key] || 0) + 1;
      return null;
    }
  }
  async function getData(user, path, body) {
    const { status, json } = await request(user, path, body);
    if (status !== 200 || !json?.success)
      throw Error(status + '-' + json?.code);
    return json.data;
  }
  async function roster(group, final = false) {
    const { participants } = await getData(
      group.organizer,
      'attendance-sessions/' + group.sessionId,
    );
    assert.equal(participants.length, 50);
    assert.deepEqual(
      new Set(participants.map((p) => p.user.id)),
      new Set(group.userIds),
    );
    if (final)
      assert.deepEqual(
        new Set(
          participants
            .filter((p) => p.status === 'present')
            .map((p) => p.user.id),
        ),
        new Set(group.userIds.filter((id) => accepted.has(id))),
      );
  }
  const start = performance.now();
  const at = (ms) => wait(Math.max(0, start + ms - performance.now()));
  async function student(user, i) {
    const group = classes[Math.floor(i / 50)];
    const slot = (i % 50) * 60 + Math.floor(i / 50);
    // Nửa đầu trong 15 giây, nửa sau trong 45 giây còn lại.
    const peakMs = slot < 1500 ? slot * 10 : 15000 + (slot - 1500) * 30;
    const windowMs = profile === 'deadline' ? 59000 : 60000;
    await at(profile === 'peak' ? peakMs : (slot * windowMs) / users.length);
    const begin = performance.now();
    if ((slot * 37) % 100 < loginPercent) {
      const login = await timed('login', async () => {
        const credentials = {
          username: 'load-student-' + String(i + 1).padStart(6, '0'),
          password: 'performance-test-only',
        };
        const data = client
          ? await client.post(apiPrefix + '/user/auth/login', credentials)
          : await getData(null, 'user/auth/login', credentials);
        assert.ok(data.accessToken);
        return data;
      });
      if (!login) return;
      if (performance.now() - start <= 60000) loginsWithinMinute++;
      user.token = login.accessToken;
    }
    const current = await timed('current', async () => {
      const list = await getData(user, 'attendance-sessions/me?scope=current');
      assert.deepEqual(
        list.map((s) => s.id),
        [group.sessionId],
      );
      return true;
    });
    if (!current) return;
    const ok = await timed('checkIn', async () => {
      const outcome = await run(user, false, group.sessionId, integrity);
      if (outcome !== 'OK') throw Error(outcome);
      return true;
    });
    if (ok) {
      accepted.add(user.userId);
      if (performance.now() - start <= 60000) withinMinute++;
      samples.journey.push(performance.now() - begin);
    }
  }
  async function teacher(group, i) {
    for (let tick = 0; tick < 12; tick++) {
      await at(tick * 5000 + i * 80);
      await timed('roster', () => roster(group));
      if (profile === 'analytics') {
        await timed('analytics', async () => {
          const code = 'LOAD' + String(i * 50 + tick + 1).padStart(6, '0');
          const report = await getData(
            group.organizer,
            'attendance/analytics/query',
            {
              scope: 'all',
              where: {
                sessionId: { equals: group.sessionId },
                userCode: { equals: code },
              },
              select: { total: true, present: true, unmarked: true },
            },
          );
          assert.equal(report.rows[0].total, 1);
          assert.equal(report.rows[0].present + report.rows[0].unmarked, 1);
        });
      }
    }
  }
  await Promise.all([...users.map(student), ...classes.map(teacher)]);
  const wall = performance.now() - start;
  if (client) {
    assert.equal(attempts.size, 3000);
    assert.ok(
      Math.max(...attempts.values()) <= (profile === 'control' ? 1 : 3),
    );
    const retried = users.filter(
      (_, i) =>
        attempts.get('load-student-' + String(i + 1).padStart(6, '0')) > 1,
    );
    console.log(
      JSON.stringify({
        requests: [...attempts.values()].reduce((a, b) => a + b, 0),
        retried: retried.length,
        recovered: retried.filter((u) => accepted.has(u.userId)).length,
      }),
    );
  }
  console.log(
    JSON.stringify({
      loginPercent,
      wall,
      errors,
      accepted: accepted.size,
      loginsWithinMinute,
      withinMinute,
    }),
  );
  for (const [name, times] of Object.entries(samples)) {
    times.sort((a, b) => a - b);
    const pct = (p) =>
      Math.round(times[Math.ceil(p * times.length) - 1] * 100) / 100;
    console.log(
      JSON.stringify({
        name,
        n: times.length,
        p50: pct(0.5),
        p95: pct(0.95),
        p99: pct(0.99),
        max: pct(1),
      }),
    );
  }
  for (const group of classes) {
    await roster(group, true);
    const rows = await readRecords(group.sessionId);
    assert.equal(rows.length, 50);
    assert.deepEqual(
      new Set(rows.filter((r) => r.status === 'present').map((r) => r.userId)),
      new Set(group.userIds.filter((id) => accepted.has(id))),
    );
  }
  console.log(
    JSON.stringify({ verified: classes.length, present: accepted.size }),
  );
  if (integrity) {
    assert.ok(accepted.size > 0);
    assert.equal(
      accepted.size + Object.values(errors).reduce((a, b) => a + b, 0),
      3000,
    );
    assert.equal(samples.roster.length, 720);
    if (profile === 'analytics') {
      assert.equal(samples.analytics.length, 720);
      const keys = [...attempts.keys()].map(
        (name) => 'auth:login-attempts:' + name,
      );
      const counters = await db.mget(...keys);
      const remaining = counters.filter((value) => value !== null).length;
      console.log(JSON.stringify({ checked: counters.length, remaining }));
      assert.equal(remaining, 0);
    }
    require('node:fs').writeFileSync(
      '/meter/accepted.json',
      JSON.stringify([...accepted]),
    );
  } else {
    assert.deepEqual(errors, {});
    assert.equal(accepted.size, 3000);
  }
};
