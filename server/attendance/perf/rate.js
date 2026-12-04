import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter } from 'k6/metrics';
import exec from 'k6/execution';

const fixture = JSON.parse(open('/data/load-data.json'));
const users = new SharedArray('rate-test users', () => fixture.users);
const ratePerSecond = Number(__ENV.RATE_PER_SEC || 100);
const durationSeconds = Number(__ENV.RATE_DURATION_SECONDS || 10);
const expectedRequests = ratePerSecond * durationSeconds;
const p95Ms = Number(__ENV.P95_MS || 250);
const sent = new Counter('check_in_sent');

if (!Number.isSafeInteger(ratePerSecond) || ratePerSecond < 1) {
  throw new Error('RATE_PER_SEC must be a positive integer');
}
if (!Number.isSafeInteger(durationSeconds) || durationSeconds < 1) {
  throw new Error('RATE_DURATION_SECONDS must be a positive integer');
}
if (users.length < expectedRequests) {
  throw new Error(
    `Rate scenario needs ${expectedRequests} unique users; fixture has ${users.length}`,
  );
}

export const options = {
  scenarios: {
    steady_rate: {
      executor: 'constant-arrival-rate',
      rate: ratePerSecond,
      timeUnit: '1s',
      duration: `${durationSeconds}s`,
      preAllocatedVUs: Math.min(users.length, ratePerSecond),
      maxVUs: users.length,
    },
  },
  thresholds: {
    'http_req_duration{endpoint:check-in}': [`p(95)<${p95Ms}`],
    'http_req_failed{endpoint:check-in}': ['rate==0'],
    checks: ['rate==1'],
    check_in_sent: [`count>=${expectedRequests}`],
    dropped_iterations: ['count==0'],
  },
};

export default function () {
  const index = exec.scenario.iterationInTest;
  const user = users[index];
  if (!user) throw new Error(`Missing unique fixture user at index ${index}`);

  const response = http.post(
    `${__ENV.API_URL}/v0/attendance/check-in`,
    JSON.stringify({
      sessionId: user.sessionId || fixture.sessionId,
      location: {
        latitude: fixture.latitude,
        longitude: fixture.longitude,
        accuracy: 10,
        timestamp: Date.now(),
        isMockLocation: false,
      },
      device: {
        deviceId: user.deviceId,
        platform: 'android',
        model: 'Performance test device',
      },
      integrity: {
        integrityToken: 'gps-attendance-loadtest-attestation',
      },
    }),
    {
      headers: {
        Authorization: `Bearer ${user.token}`,
        'Content-Type': 'application/json',
      },
      tags: { endpoint: 'check-in' },
    },
  );
  sent.add(1);
  check(response, {
    'rate check-in accepted': (result) => {
      if (result.status !== 200) return false;
      try {
        const body = result.json();
        return body.success === true && body.data.status === 'VALID';
      } catch (_) {
        return false;
      }
    },
  });
}
