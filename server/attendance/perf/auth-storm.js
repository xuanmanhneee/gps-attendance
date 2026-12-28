import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter, Trend } from 'k6/metrics';
import exec from 'k6/execution';

// Kịch bản Auth Storm tách riêng khỏi luồng check-in / CDC:
// đo khả năng chịu tải cho POST /v0/user/auth/login -> POST /v0/user/auth/refresh -> POST /v0/user/auth/logout.
//
// Lưu ý trung thực:
// - prepare-load.ts tạo mật khẩu fixture bằng bcrypt cost = 4 (mặc định production cost = 10),
//   nên số liệu đo trên fixture loadtest chỉ phản ánh overhead API/DB/Redis và thấp hơn chi phí CPU bcrypt thật.
// - Khi LOAD_TEST_MODE !== 'true', DeviceRateLimitGuard dùng Redis chung toàn cụm theo
//   (login:account_ip, deviceId, IP NAT ceiling >= 600/60s) để chống brute-force mà không chặn nhầm Wi-Fi NAT.

const users = new SharedArray('auth-storm users', () => {
  return JSON.parse(open('/data/load-data.json')).users;
});

const apiUrl = __ENV.API_URL || 'http://load-balancer';
const password = __ENV.LOAD_USER_PASSWORD || 'performance-test-only';
const ratePerSecond = Number(__ENV.AUTH_RATE_PER_SEC || 30);
const durationSeconds = Number(__ENV.AUTH_DURATION_SECONDS || 30);
const p95LoginMs = Number(__ENV.AUTH_LOGIN_P95_MS || 500);
const p95RefreshMs = Number(__ENV.AUTH_REFRESH_P95_MS || 250);
const preAllocatedVUs = Number(
  __ENV.PRE_ALLOCATED_VUS || Math.min(users.length, Math.max(ratePerSecond, 10)),
);

const loginDuration = new Trend('auth_login_duration_ms');
const refreshDuration = new Trend('auth_refresh_duration_ms');
const logoutDuration = new Trend('auth_logout_duration_ms');
const auth429Count = new Counter('auth_rate_limited_429');
const authSuccessCount = new Counter('auth_flow_completed');

if (!Number.isSafeInteger(ratePerSecond) || ratePerSecond < 1) {
  throw new Error('AUTH_RATE_PER_SEC must be a positive integer');
}
if (!Number.isSafeInteger(durationSeconds) || durationSeconds < 1) {
  throw new Error('AUTH_DURATION_SECONDS must be a positive integer');
}
if (users.length < ratePerSecond * durationSeconds) {
  throw new Error(
    `Auth storm needs ${ratePerSecond * durationSeconds} unique fixture users; found ${users.length}`,
  );
}

export const options = {
  scenarios: {
    auth_storm: {
      executor: 'constant-arrival-rate',
      rate: ratePerSecond,
      timeUnit: '1s',
      duration: `${durationSeconds}s`,
      preAllocatedVUs,
      maxVUs: Math.min(users.length, Math.max(preAllocatedVUs * 4, 200)),
    },
  },
  thresholds: {
    'http_req_duration{endpoint:auth-login}': [`p(95)<${p95LoginMs}`],
    'http_req_duration{endpoint:auth-refresh}': [`p(95)<${p95RefreshMs}`],
    'http_req_failed{endpoint:auth-login}': ['rate<0.01'],
    'http_req_failed{endpoint:auth-refresh}': ['rate<0.01'],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(50)', 'p(90)', 'p(95)', 'p(99)'],
};

export default function () {
  const idx = exec.scenario.iterationInTest % users.length;
  const user = users[idx];
  const username = `load-student-${String(idx + 1).padStart(6, '0')}`;
  const baseHeaders = {
    'Content-Type': 'application/json',
    'x-device-id': user.deviceId,
  };

  // 1. Login
  const loginRes = http.post(
    `${apiUrl}/v0/user/auth/login`,
    JSON.stringify({ username, password }),
    { headers: baseHeaders, timeout: '10s', tags: { endpoint: 'auth-login' } },
  );
  loginDuration.add(loginRes.timings.duration);
  if (loginRes.status === 429) auth429Count.add(1);

  let accessToken = null;
  let refreshToken = null;
  const loginOk = check(loginRes, {
    'login 200 with tokens': (r) => {
      if (r.status !== 200) return false;
      try {
        const body = r.json();
        accessToken = body?.data?.accessToken ?? null;
        refreshToken = body?.data?.refreshToken ?? null;
        return body?.success === true && Boolean(accessToken) && Boolean(refreshToken);
      } catch (_) {
        return false;
      }
    },
  });
  if (!loginOk) return;

  // 2. Refresh
  const refreshRes = http.post(
    `${apiUrl}/v0/user/auth/refresh`,
    JSON.stringify({ refreshToken }),
    { headers: baseHeaders, timeout: '10s', tags: { endpoint: 'auth-refresh' } },
  );
  refreshDuration.add(refreshRes.timings.duration);
  if (refreshRes.status === 429) auth429Count.add(1);

  let nextAccess = accessToken;
  let nextRefresh = refreshToken;
  const refreshOk = check(refreshRes, {
    'refresh 200 with rotated tokens': (r) => {
      if (r.status !== 200 && r.status !== 201) return false;
      try {
        const body = r.json();
        nextAccess = body?.data?.accessToken ?? nextAccess;
        nextRefresh = body?.data?.refreshToken ?? nextRefresh;
        return body?.success === true && Boolean(body?.data?.accessToken);
      } catch (_) {
        return false;
      }
    },
  });
  if (!refreshOk) return;

  // 3. Logout (thu hồi session vừa cấp để không làm phình bảng refresh_sessions)
  const logoutRes = http.post(
    `${apiUrl}/v0/user/auth/logout`,
    JSON.stringify({ refreshToken: nextRefresh }),
    {
      headers: {
        ...baseHeaders,
        Authorization: `Bearer ${nextAccess}`,
      },
      timeout: '10s',
      tags: { endpoint: 'auth-logout' },
    },
  );
  logoutDuration.add(logoutRes.timings.duration);
  check(logoutRes, { 'logout 200': (r) => r.status === 200 });
  authSuccessCount.add(1);
}

export function handleSummary(data) {
  const summary = {
    flowCompleted: data.metrics.auth_flow_completed?.values?.count ?? 0,
    rateLimited429: data.metrics.auth_rate_limited_429?.values?.count ?? 0,
    loginP95Ms: data.metrics['http_req_duration{endpoint:auth-login}']?.values?.['p(95)'],
    refreshP95Ms: data.metrics['http_req_duration{endpoint:auth-refresh}']?.values?.['p(95)'],
    loginFailRate: data.metrics['http_req_failed{endpoint:auth-login}']?.values?.rate ?? 0,
    refreshFailRate: data.metrics['http_req_failed{endpoint:auth-refresh}']?.values?.rate ?? 0,
    droppedIterations: data.metrics.dropped_iterations?.values?.count ?? 0,
    checksRate: data.metrics.checks?.values?.rate ?? 0,
  };
  return {
    '/results/auth-storm-summary.json': `${JSON.stringify(data, null, 2)}\n`,
    stdout: `auth-storm summary: ${JSON.stringify(summary)}\n`,
  };
}
