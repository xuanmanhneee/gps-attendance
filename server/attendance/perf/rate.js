import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter } from 'k6/metrics';
import exec from 'k6/execution';

const fixture = JSON.parse(open('/data/load-meta.json'));
export const users = new SharedArray('rate-test users', () => {
  return JSON.parse(open('/data/load-data.json')).users;
});
const ratePerSecond = Number(__ENV.RATE_PER_SEC || 100);
const durationSeconds = Number(__ENV.RATE_DURATION_SECONDS || 10);
const expectedRequests = ratePerSecond * durationSeconds;
const p95Ms = Number(__ENV.P95_MS || 500);
const p99Ms = Number(__ENV.P99_MS || 1000);
const discardResponseBodies =
  String(__ENV.DISCARD_RESPONSE_BODIES || 'false').toLowerCase() === 'true';
const preAllocatedVUs = Number(
  __ENV.PRE_ALLOCATED_VUS || Math.min(users.length, ratePerSecond),
);
const sent = new Counter('check_in_sent');
const completed = new Counter('check_in_completed');
const accepted = new Counter('check_in_accepted');
const applicationHttpFailures = new Counter(
  'check_in_application_http_failures',
);
const backpressure503 = new Counter('check_in_backpressure_503');
const infrastructureFailures = new Counter('check_in_infrastructure_failures');
const infrastructureHttp502 = new Counter('check_in_infrastructure_http_502');
const infrastructureTransportFailures = new Counter(
  'check_in_infrastructure_transport_failures',
);
const infrastructureEof = new Counter('check_in_infrastructure_eof');
const infrastructureConnectionReset = new Counter(
  'check_in_infrastructure_connection_reset',
);
const infrastructureDnsLookup = new Counter(
  'check_in_infrastructure_dns_lookup',
);
const infrastructureTimeout = new Counter('check_in_infrastructure_timeout');

if (!Number.isSafeInteger(ratePerSecond) || ratePerSecond < 1) {
  throw new Error('RATE_PER_SEC must be a positive integer');
}
if (!Number.isSafeInteger(durationSeconds) || durationSeconds < 1) {
  throw new Error('RATE_DURATION_SECONDS must be a positive integer');
}
if (
  !Number.isSafeInteger(preAllocatedVUs) ||
  preAllocatedVUs < ratePerSecond ||
  preAllocatedVUs > users.length
) {
  throw new Error(
    `PRE_ALLOCATED_VUS must be an integer between RATE_PER_SEC (${ratePerSecond}) and fixture users (${users.length})`,
  );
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
      preAllocatedVUs,
      maxVUs: users.length,
    },
  },
  thresholds: {
    'http_req_duration{endpoint:check-in}': [
      `p(95)<${p95Ms}`,
      `p(99)<${p99Ms}`,
    ],
    'http_req_failed{endpoint:check-in}': ['rate<0.01'],
    checks: ['rate==1'],
    check_in_sent: [`count>=${expectedRequests}`],
    dropped_iterations: ['count==0'],
  },
  summaryTrendStats: [
    'avg',
    'min',
    'med',
    'max',
    'p(50)',
    'p(90)',
    'p(95)',
    'p(99)',
  ],
  discardResponseBodies,
  noConnectionReuse: false,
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
        'Idempotency-Key': `load-${user.sessionId || fixture.sessionId}-${user.deviceId}-${__VU}-${__ITER}`,
      },
      timeout: '10s',
      tags: { endpoint: 'check-in' },
    },
  );
  sent.add(1);
  if (response.status === 502) {
    infrastructureFailures.add(1);
    infrastructureHttp502.add(1);
  } else if (response.status === 0) {
    infrastructureFailures.add(1);
    infrastructureTransportFailures.add(1);
    const error = String(response.error || '').toLowerCase();
    if (/eof/.test(error)) infrastructureEof.add(1);
    else if (/connection reset|reset by peer/.test(error))
      infrastructureConnectionReset.add(1);
    else if (/dns|lookup|name resolution|no such host/.test(error))
      infrastructureDnsLookup.add(1);
    else if (/timeout|timed out/.test(error)) infrastructureTimeout.add(1);
  } else if (response.status >= 400) {
    applicationHttpFailures.add(1);
    if (response.status === 503) backpressure503.add(1);
  }

  let wasCompleted = false;
  let wasAccepted = false;
  if (response.status === 200) {
    if (discardResponseBodies) {
      wasCompleted = true;
      wasAccepted = true;
    } else {
      try {
        const body = response.json();
        wasCompleted = body.success === true;
        wasAccepted = wasCompleted && body.data.status === 'VALID';
      } catch (_) {
        wasCompleted = false;
        wasAccepted = false;
      }
    }
  }
  if (wasCompleted) completed.add(1);
  if (wasAccepted) accepted.add(1);
  check(response, { 'rate check-in accepted': () => wasAccepted });
}

export function handleSummary(data) {
  return {
    '/results/k6-summary.json': `${JSON.stringify(data, null, 2)}\n`,
    stdout: `k6 summary written: ${JSON.stringify({
      checkInSent: data.metrics.check_in_sent?.values?.count ?? 0,
      checkInCompleted: data.metrics.check_in_completed?.values?.count ?? 0,
      checkInAccepted: data.metrics.check_in_accepted?.values?.count ?? 0,
      applicationHttpFailures:
        data.metrics.check_in_application_http_failures?.values?.count ?? 0,
      backpressure503:
        data.metrics.check_in_backpressure_503?.values?.count ?? 0,
      infrastructureFailures:
        data.metrics.check_in_infrastructure_failures?.values?.count ?? 0,
      infrastructureHttp502:
        data.metrics.check_in_infrastructure_http_502?.values?.count ?? 0,
      infrastructureTransportFailures:
        data.metrics.check_in_infrastructure_transport_failures?.values
          ?.count ?? 0,
      infrastructureEof:
        data.metrics.check_in_infrastructure_eof?.values?.count ?? 0,
      infrastructureConnectionReset:
        data.metrics.check_in_infrastructure_connection_reset?.values?.count ??
        0,
      infrastructureDnsLookup:
        data.metrics.check_in_infrastructure_dns_lookup?.values?.count ?? 0,
      infrastructureTimeout:
        data.metrics.check_in_infrastructure_timeout?.values?.count ?? 0,
      p95Ms:
        data.metrics['http_req_duration{endpoint:check-in}']?.values?.['p(95)'],
      httpFailedRate:
        data.metrics['http_req_failed{endpoint:check-in}']?.values?.rate,
      droppedIterations: data.metrics.dropped_iterations?.values?.count ?? 0,
    })}\n`,
  };
}
