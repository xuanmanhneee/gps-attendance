import { signedRequest } from './signed-request.js';
import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter, Trend } from 'k6/metrics';
import exec from 'k6/execution';

// Không nhân toàn bộ khóa và JWT của 10.000 người cho từng VU.
const loadData = () => JSON.parse(open('/data/load-data.json'));
const users = new SharedArray('load users', () => loadData().users);
const fixture = new SharedArray('session', () => {
  const { sessionId, latitude, longitude, organizer } = loadData();
  return [{ sessionId, latitude, longitude, organizer }];
})[0];
const timeUnit = __ENV.LOAD_TIME_UNIT || '1m';
// rate: rải đều mọi check-in trong LOAD_TIME_UNIT.
// burst: mỗi sinh viên một VU, tất cả gửi cùng lúc (giống cả lớp bấm điểm
// danh ngay khi phiên mở).
const mode = __ENV.LOAD_MODE || 'rate';
const p95Ms = Number(__ENV.P95_MS || 1000);
const sent = new Counter('check_in_sent');
const proxyFirstByte = new Trend('proxy_first_byte_ms', true);
const upstreamConnect = new Trend('upstream_connect_ms', true);
const upstreamHeader = new Trend('upstream_header_ms', true);

const scenarios = {
  rate: {
    executor: 'constant-arrival-rate',
    rate: users.length,
    timeUnit,
    duration: timeUnit,
    preAllocatedVUs: Number(__ENV.LOAD_VUS || 100),
  },
  burst: {
    executor: 'per-vu-iterations',
    vus: users.length,
    iterations: 1,
    maxDuration: '60s',
  },
};
if (!scenarios[mode]) {
  throw new Error(`LOAD_MODE must be one of: ${Object.keys(scenarios)}`);
}

const mixed = __ENV.LOAD_MIXED === 'true';
const firstDuration = new Trend('first_check_in_ms', true);
const reads = new Trend('my_sessions_ms', true);
const firstAccepted = new Counter('first_accepted');
const repeatCount = new Counter('repeated_check_ins');

export const options = {
  scenarios: {
    check_in: scenarios[mode],
    ...(mixed && {
      background: {
        executor: 'constant-vus',
        vus: 3,
        duration: timeUnit,
        exec: 'background',
      },
    }),
  },
  thresholds: {
    'http_req_duration{endpoint:check-in}': [`p(95)<${p95Ms}`],
    'http_req_failed{endpoint:check-in}': ['rate<0.01'],
    checks: ['rate>0.99'],
    dropped_iterations: ['count==0'],
    check_in_sent: [`count==${users.length}`],
    first_accepted: [`count==${users.length}`],
  },
};

export function background() {
  const index = exec.scenario.iterationInTest % users.length;
  const api = __ENV.API_URL + '/v2/';
  const auth = (token) => ({ headers: { Authorization: 'Bearer ' + token } });
  const start = Date.now();
  const me = http.get(
    api + 'attendance-sessions/me?scope=current',
    auth(users[index].token),
  );
  reads.add(Date.now() - start);
  const detail = http.get(
    api + 'attendance-sessions/' + fixture.sessionId,
    auth(fixture.organizer.token),
  );
  const login = http.post(
    api + 'user/auth/login',
    JSON.stringify({
      username: 'load-student-' + String(index + 1).padStart(6, '0'),
      password: 'performance-test-only',
    }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  check(me, { 'me available': (r) => r.status === 200 });
  check(detail, { 'dashboard available': (r) => r.status === 200 });
  check(login, {
    'login available': (r) => r.status === 200 || r.status === 201,
  });
  sleep(1);
}

// Header do nginx (perf/nginx.conf) gắn, đơn vị giây.
function recordProxyTimings(response) {
  const seconds = (name) => Number(response.headers[name]);
  const timings = [
    [proxyFirstByte, seconds('X-Proxy-First-Byte-Time')],
    [upstreamConnect, seconds('X-Upstream-Connect-Time')],
    [upstreamHeader, seconds('X-Upstream-Header-Time')],
  ];
  for (const [trend, value] of timings) {
    if (Number.isFinite(value)) trend.add(value * 1000);
  }
}

export default async function () {
  // Chờ mọi VU khởi tạo xong để các request burst thực sự đến cùng lúc.
  if (mode === 'burst') sleep(2);
  const index = exec.scenario.iterationInTest;
  // Arrival-rate executor có thể bắt đầu thêm một iteration đúng ranh giới
  // duration; chỉ gửi đúng một request cho mỗi sinh viên trong fixture.
  if (index >= users.length) return;
  const user = users[index];
  const start = Date.now();
  const response = http.request(...(await signedRequest(fixture, user)));
  firstDuration.add(Date.now() - start);
  if (response.status === 201 && response.json('data.status') === 'VALID')
    firstAccepted.add(1);
  if (mixed && index % 10 === 0) {
    const request = await signedRequest(fixture, user);
    request[3].tags = { endpoint: 'repeat' };
    request[3].responseCallback = http.expectedStatuses(409);
    const repeat = http.request(...request);
    repeatCount.add(1);
    check(repeat, { 'repeat blocked': (r) => r.status === 409 });
  }
  sent.add(1);
  recordProxyTimings(response);

  check(response, {
    'check-in accepted': (r) => {
      if (r.status !== 201) return false;
      try {
        const body = r.json();
        return body.success === true && body.data.status === 'VALID';
      } catch (_) {
        return false;
      }
    },
  });
}
