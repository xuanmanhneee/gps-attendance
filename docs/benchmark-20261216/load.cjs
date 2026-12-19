const http = require('node:http');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const {
  apiVersion = 0,
  sessionId: defaultSessionId,
  users,
  latitude,
  longitude,
} = require(process.env.LOAD_DATA_PATH || '/perf-data/load-data.json');
const a = process.argv[2] === 'a',
  lms = process.argv[2] === 'c',
  mock = process.argv[3] === 'test';
assert.equal(new Set(users.map((u) => u.userId)).size, users.length);
assert.equal(new Set(users.map((u) => u.deviceId)).size, users.length);
const agent = new http.Agent({
  keepAlive: true,
  maxSockets: users.length > 2550 ? 10000 : 2000,
});
const apiPrefix = apiVersion === 2 ? '/v2' : '/v0';
function request(user, path, body) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: process.env.LOOPBACK_PORT ? '127.0.0.1' : lms ? 'lms' : 'api',
        port: Number(process.env.LOOPBACK_PORT) || (lms ? 3100 : 3000),
        path: apiPrefix + '/' + path,
        agent,
        method: body ? 'POST' : 'GET',
        headers: {
          ...(user && { Authorization: 'Bearer ' + user.token }),
          'Content-Type': 'application/json',
        },
      },
      (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => {
          let json;
          try {
            json = JSON.parse(text);
          } catch {}
          resolve({ status: res.statusCode, json });
        });
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.setTimeout(users.length > 2550 ? 90000 : 15000, () =>
      req.destroy(new Error('timeout')),
    );
    req.end(JSON.stringify(body));
  });
}
const accepted = new Set();
async function run(
  user,
  read,
  sessionId = defaultSessionId,
  verifyIntegrity = false,
) {
  if (read) {
    const { status, json } = await request(user, 'attendance-sessions/me');
    return status === 200 && json?.success ? 'OK' : 'read-' + status;
  }
  const { deviceId, publicKey } = user;
  const device = {
    deviceId,
    platform: 'android',
    model: 'Performance test device',
  };
  let integrity = { integrityToken: 'gps-attendance-loadtest-attestation' };
  if (verifyIntegrity) {
    const challenge = await request(user, 'devices/challenge', {});
    const nonce = challenge.json?.data?.nonce;
    if (!nonce) return 'device-challenge-' + challenge.status;
    const message = JSON.stringify([
      'gps-register-v1',
      user.userId,
      nonce,
      publicKey,
      deviceId,
      device.platform,
      device.model,
    ]);
    const registered = await request(user, 'devices/register', {
      device,
      integrity: {
        nonce,
        publicKey,
        signature: sign(user, message),
        integrityToken: null,
      },
    });
    if (!registered.json?.success)
      return 'device-register-' + registered.status;
  }
  if (!mock) {
    const c = await request(
      user,
      a ? 'attendance/attestation-challenge' : 'attendance/challenge',
      a ? { sessionId, deviceId } : { sessionId },
    );
    if (!c.json?.success || (!lms && !c.json.data?.nonce))
      return 'challenge-' + c.status;
    integrity = lms
      ? { integrityToken: null }
      : { nonce: c.json.data.nonce, integrityToken: null };
    assert(a || lms || c.json.data.userId === user.userId);
    if (verifyIntegrity)
      integrity.integrityToken = 'mock:valid:' + integrity.nonce;
  }
  const location = {
    latitude,
    longitude,
    accuracy: 10,
    timestamp: Date.now(),
    isMockLocation: false,
  };
  if (!a && !lms) {
    const message = JSON.stringify([
      'gps-check-in-v1',
      user.userId,
      integrity.nonce,
      publicKey,
      deviceId,
      device.platform,
      device.model,
      sessionId,
      latitude,
      longitude,
      10,
      location.timestamp,
      false,
    ]);
    integrity.publicKey = publicKey;
    integrity.signature = sign(user, message);
  }
  const { status, json } = await request(user, 'attendance/check-in', {
    sessionId,
    device,
    location,
    integrity,
  });
  return status === (a ? 200 : 201) &&
    json?.success &&
    json.data?.status === 'VALID'
    ? 'OK'
    : 'submit-' + status + '-' + (json?.code || json?.data?.status);
}
function sign(user, message) {
  return crypto
    .sign('sha256', Buffer.from(message), {
      key: Buffer.from(user.privateKey, 'base64'),
      format: 'der',
      type: 'pkcs8',
    })
    .toString('base64');
}
async function batch(label, group, rate = 0) {
  const counts = {},
    times = [],
    begin = performance.now();
  let lastStart = 0;
  await Promise.all(
    group.map(async (user, i) => {
      if (rate) await delay((1000 * i) / rate);
      const start = performance.now();
      lastStart = start - begin;
      const outcome = await run(user, label === 'read').catch((e) =>
        e.name === 'AssertionError' ? Promise.reject(e) : e.code || e.message,
      );
      if (outcome === 'OK' && label !== 'read') accepted.add(user.userId);
      counts[outcome] = (counts[outcome] || 0) + 1;
      if (outcome === 'OK') times.push(performance.now() - start);
    }),
  );
  const ms = performance.now() - begin;
  times.sort((a, b) => a - b);
  const pct = (p) =>
    times.length ? +times[Math.ceil(times.length * p) - 1].toFixed(1) : null;
  assert.equal(
    Object.values(counts).reduce((x, y) => x + y),
    group.length,
  );
  console.log(
    JSON.stringify({
      label,
      counts,
      ms: Math.round(ms),
      spread: Math.round(lastStart),
      p50: pct(0.5),
      p95: pct(0.95),
      p99: pct(0.99),
      okPerSec: Math.round((times.length * 1000) / ms),
    }),
  );
  await delay(1500);
}
async function main() {
  if (users.length === 300) {
    await batch('nat300', users);
    await batch('read', users);
  } else {
    assert.equal(users.length, 2550);
    await batch('warm', users.slice(0, 50));
    await batch('rate200', users.slice(50, 1050), 200);
    await batch('burst300', users.slice(1050, 1350));
    await batch('burst1200', users.slice(1350));
    await batch('read', users.slice(0, 300));
  }
}
const Redis = require(process.env.LOOPBACK_PORT ? 'ioredis' : '/app/node_modules/ioredis');
const db = new Redis({ host:process.env.LOOPBACK_PORT ? '127.0.0.1' : 'redis', port:Number(process.env.REDIS_PORT)||6379, keyPrefix:apiVersion===2?'source:1:':'' });
async function readRecords(sessionId = defaultSessionId) {
  const values = await db.hvals('attendance:buffer:' + sessionId);
  return values
    .filter((raw) => raw !== '@device')
    .map((raw) => JSON.parse(raw));
}
async function verify() {
  const rows = await readRecords();
  const present = rows
    .filter((r) => r.status === 'present')
    .map((r) => r.userId);
  console.log(
    JSON.stringify({
      rows: rows.length,
      present: present.length,
      accepted: accepted.size,
    }),
  );
  assert.deepEqual(
    new Set(rows.map((r) => r.userId)),
    new Set(users.map((u) => u.userId)),
  );
  assert.equal(rows.length, users.length);
  assert.deepEqual(new Set(present), accepted);
}

if (require.main === module)
  main()
    .then(verify)
    .finally(() => {
      db.disconnect();
      agent.destroy();
    });
module.exports = {
  apiPrefix,
  users,
  sessionId: defaultSessionId,
  db,
  run,
  request,
  agent,
  readRecords,
};
