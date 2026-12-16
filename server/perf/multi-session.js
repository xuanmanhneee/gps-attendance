import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';
import { Trend } from 'k6/metrics';
import { signedRequest } from './signed-request.js';

// Mỗi người tham gia tất cả các phiên. Chạy sau prepare với cùng bộ khóa.
const [fixture] = new SharedArray('sessions', () => {
  const { users, organizer, latitude, longitude } = JSON.parse(
    open('/data/load-data.json'),
  );
  return [{ users: users.slice(0, 50), organizer, latitude, longitude }];
});
const count = Number(__ENV.SESSIONS || 3);
const base = __ENV.API_URL + '/v0/attendance-sessions';
const headers = ({ token }) => ({
  headers: {
    Authorization: 'Bearer ' + token,
    'Content-Type': 'application/json',
  },
});
const current = new Trend('current_ms', true);
const history = new Trend('history_ms', true);
const first = new Trend('first_check_in_ms', true);
export const options = {
  scenarios: {
    participants: {
      executor: 'per-vu-iterations',
      vus: fixture.users.length,
      iterations: count,
      maxDuration: '2m',
    },
  },
  thresholds: {
    checks: ['rate==1'],
    http_req_failed: ['rate==0'],
    iterations: [`count==${fixture.users.length * count}`],
  },
};

export function setup() {
  const codes = fixture.users.map(
    (_, i) => 'LOAD' + String(i + 1).padStart(6, '0'),
  );
  return Array.from({ length: count }, (_, i) => {
    const now = Date.now();
    const res = http.post(
      base,
      JSON.stringify({
        title: 'PERF_TEST_multi_' + now + '_' + i,
        latitude: fixture.latitude,
        longitude: fixture.longitude,
        radius: 100,
        openAt: new Date(now - 60000),
        closeAt: new Date(now + 600000),
        participantCriteria: { codeFilter: { include: codes } },
      }),
      headers(fixture.organizer),
    );
    if (res.status !== 201)
      throw new Error('Session creation failed: ' + res.status);
    return res.json('data.id');
  });
}

export default async function (ids) {
  const user = fixture.users[__VU - 1];
  const sessionId = ids[(__VU - 1 + __ITER) % ids.length];
  if (__ENV.LOAD_MODE !== 'burst') sleep(Math.random());
  const start = Date.now();
  const response = http.request(
    ...(await signedRequest({ ...fixture, sessionId }, user)),
  );
  first.add(Date.now() - start);
  check(response, {
    'first accepted': (r) =>
      r.status === 201 && r.json('data.status') === 'VALID',
  });
  for (const [scope, trend] of [
    ['current', current],
    ['history', history],
  ]) {
    const res = http.get(base + '/me?scope=' + scope, headers(user));
    trend.add(res.timings.duration);
    check(res, {
      [scope]: (r) =>
        r.status === 200 &&
        (scope === 'history' || r.json('data').some((s) => s.id === sessionId)),
    });
  }
}
