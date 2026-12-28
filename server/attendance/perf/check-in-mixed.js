import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter, Trend } from 'k6/metrics';
import exec from 'k6/execution';

const fixture = JSON.parse(open('/data/load-data.json'));
const users = new SharedArray('mixed load users', () => fixture.users);
const expectedVus = Number(__ENV.LOAD_VUS || 1000);
const validCount = Math.floor(users.length * 0.75);
const reviewCount = Math.floor(users.length * 0.15);
const rejectedStart = validCount + reviewCount;
const rejectedCount = users.length - rejectedStart;
const outOfRangeEnd = rejectedStart + Math.ceil(rejectedCount / 2);
const reviewsToApprove = Math.floor(reviewCount / 3);
const expectedAttempts = users.length + rejectedCount * 3;
const checkInSent = new Counter('check_in_sent');
const reviewResolutionSent = new Counter('review_resolution_sent');
const checkInDuration = new Trend('mixed_check_in_duration_ms');
const reviewResolutionDuration = new Trend('review_resolution_duration_ms');
const outcomeP95Ms = {
  valid: Number(__ENV.MIXED_P95_VALID_MS || 500),
  review: Number(__ENV.MIXED_P95_REVIEW_MS || 500),
  reject: Number(__ENV.MIXED_P95_REJECT_MS || 500),
  retry: Number(__ENV.MIXED_P95_RETRY_MS || 500),
};
const p99Ms = Number(__ENV.P99_MS || 1000);

for (const [outcome, threshold] of Object.entries(outcomeP95Ms)) {
  if (!Number.isFinite(threshold) || threshold <= 0) {
    throw new Error(`MIXED_P95_${outcome.toUpperCase()}_MS must be positive`);
  }
}

if (users.length !== expectedVus) {
  throw new Error(
    `Expected ${expectedVus} fixture users, found ${users.length}`,
  );
}
if (fixture.sessions?.length !== 1) {
  throw new Error('Mixed-outcome load test requires exactly one session');
}

const scenarios = {
  mixed_check_in: {
    executor: 'per-vu-iterations',
    vus: expectedVus,
    iterations: 1,
    maxDuration: '90s',
  },
};

if (reviewsToApprove > 0) {
  scenarios.lecturer_review = {
    executor: 'per-vu-iterations',
    vus: 1,
    iterations: 1,
    startTime: '12s',
    maxDuration: '90s',
    exec: 'reviewAttempts',
  };
}

export const options = {
  scenarios,
  thresholds: {
    'http_req_failed{endpoint:check-in,outcome:valid}': ['rate<0.01'],
    'http_req_failed{endpoint:check-in,outcome:review}': ['rate<0.01'],
    'http_req_failed{endpoint:check-in,outcome:reject}': ['rate<0.01'],
    'http_req_failed{endpoint:check-in,outcome:retry}': ['rate<0.01'],
    [`http_req_duration{endpoint:check-in,outcome:valid}`]: [
      `p(95)<${outcomeP95Ms.valid}`,
    ],
    [`http_req_duration{endpoint:check-in,outcome:review}`]: [
      `p(95)<${outcomeP95Ms.review}`,
    ],
    [`http_req_duration{endpoint:check-in,outcome:reject}`]: [
      `p(95)<${outcomeP95Ms.reject}`,
    ],
    [`http_req_duration{endpoint:check-in,outcome:retry}`]: [
      `p(95)<${outcomeP95Ms.retry}`,
    ],
    'http_req_duration{endpoint:check-in}': [`p(99)<${p99Ms}`],
    'http_req_failed{endpoint:review-detail}': ['rate==0'],
    'http_req_failed{endpoint:review-resolution}': ['rate==0'],
    checks: ['rate==1'],
    check_in_sent: [`count==${expectedAttempts}`],
    review_resolution_sent: [`count==${reviewsToApprove}`],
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
};

const longitudeAtDistance = (distanceMeters) =>
  fixture.longitude +
  distanceMeters /
    (111_320 * Math.cos((fixture.latitude * Math.PI) / 180));

const outcomeForUser = (index) => {
  if (index < validCount) return 'VALID';
  if (index < rejectedStart) return 'REVIEW';
  return 'REJECTED';
};

const locationForUser = (index) => {
  if (index < validCount) {
    return {
      latitude: fixture.latitude,
      longitude: fixture.longitude,
      accuracy: 10,
      isMockLocation: false,
    };
  }
  if (index < rejectedStart) {
    return {
      latitude: fixture.latitude,
      longitude: longitudeAtDistance(20),
      accuracy: 10,
      isMockLocation: false,
    };
  }
  if (index < rejectedStart + Math.ceil(rejectedCount / 2)) {
    return {
      latitude: fixture.latitude,
      longitude: longitudeAtDistance(50),
      accuracy: 10,
      isMockLocation: false,
    };
  }
  return {
    latitude: fixture.latitude,
    longitude: fixture.longitude,
    accuracy: 10,
    isMockLocation: true,
  };
};

const sendCheckIn = (user, index, attemptNumber = 1) => {
  const expectedOutcome = outcomeForUser(index);
  const outcome =
    attemptNumber > 1
      ? 'retry'
      : expectedOutcome === 'REJECTED'
        ? 'reject'
        : expectedOutcome.toLowerCase();
  const response = http.post(
    `${__ENV.API_URL}/v0/attendance/check-in`,
    JSON.stringify({
      sessionId: user.sessionId || fixture.sessionId,
      location: {
        ...locationForUser(index),
        timestamp: Date.now(),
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
        // Mỗi lần thử lại của nhánh rejected là một attempt nghiệp vụ mới (để kích hoạt TOO_MANY_ATTEMPTS);
        // kịch bản replay idempotent cùng key & payload nằm riêng trong check-in-race.js.
        'Idempotency-Key': `mixed-${user.sessionId || fixture.sessionId}-${user.deviceId}-${__VU}-${__ITER}-${attemptNumber}`,
      },
      tags: { endpoint: 'check-in', outcome },
    },
  );
  checkInSent.add(1);
  checkInDuration.add(response.timings.duration, { outcome });
  check(response, {
    'check-in outcome and validation reason match cohort': (result) => {
      if (result.status !== 200) return false;
      try {
        const body = result.json();
        if (body.success !== true || body.data.status !== expectedOutcome) {
          return false;
        }
        const reasons = body.data.reasons ?? [];
        if (index >= validCount && index < rejectedStart) {
          return (
            reasons.includes('UNCERTAIN_BOUNDARY') &&
            reasons.includes('NEAR_LECTURER')
          );
        }
        if (index >= rejectedStart) {
          const expectedReason =
            attemptNumber > 3
              ? 'TOO_MANY_ATTEMPTS'
              : index < outOfRangeEnd
                ? 'OUT_OF_RANGE'
                : 'MOCK_LOCATION';
          return reasons.includes(expectedReason);
        }
        return true;
      } catch (_) {
        return false;
      }
    },
  });
};

export function setup() {
  const response = http.post(
    `${__ENV.API_URL}/v0/attendance-sessions/${fixture.sessionId}/lecturer-location-verification`,
    JSON.stringify({
      latitude: fixture.latitude,
      longitude: fixture.longitude,
      accuracy: 5,
      timestamp: new Date().toISOString(),
    }),
    {
      headers: {
        Authorization: `Bearer ${fixture.lecturerToken}`,
        'Content-Type': 'application/json',
      },
      tags: { endpoint: 'lecturer-verification' },
    },
  );
  let verification;
  try {
    verification = response.json();
  } catch (_) {
    verification = null;
  }
  const isVerified =
    (response.status === 200 || response.status === 201) &&
    verification &&
    verification.success === true &&
    verification.data &&
    verification.data.status === 'PASS';
  check(response, {
    'lecturer location is verified': () => isVerified,
  });
  if (!isVerified) {
    throw new Error(
      `Lecturer location verification failed with HTTP ${response.status}`,
    );
  }
}

export default function () {
  sleep(2);
  const index = exec.scenario.iterationInTest;
  const user = users[index];
  sendCheckIn(user, index);

  if (index >= rejectedStart) {
    for (let retry = 0; retry < 3; retry += 1) {
      sleep(10);
      sendCheckIn(user, index, retry + 2);
    }
  }
}

export function reviewAttempts() {
  const detailUrl = `${__ENV.API_URL}/v0/attendance-sessions/${fixture.sessionId}/detail`;
  const deadline = Date.now() + 60_000;
  let pendingReviews = [];

  while (Date.now() < deadline) {
    const response = http.get(detailUrl, {
      headers: { Authorization: `Bearer ${fixture.lecturerToken}` },
      tags: { endpoint: 'review-detail' },
    });
    if (response.status !== 200) {
      throw new Error(
        `Unable to load review attempts: HTTP ${response.status}`,
      );
    }
    const body = response.json();
    if (!body.success || !Array.isArray(body.data.attempts)) {
      throw new Error('Review detail response has an unexpected shape');
    }
    pendingReviews = body.data.attempts
      .filter((attempt) => attempt.result === 'REVIEW')
      .sort((left, right) => left.id - right.id);
    if (pendingReviews.length >= reviewCount) break;
    sleep(1);
  }

  if (pendingReviews.length < reviewCount) {
    throw new Error(
      `Expected ${reviewCount} review attempts, found ${pendingReviews.length}`,
    );
  }

  for (const attempt of pendingReviews.slice(0, reviewsToApprove)) {
    const startedAt = Date.now();
    const response = http.post(
      `${__ENV.API_URL}/v0/attendance-sessions/${fixture.sessionId}/attempts/${attempt.id}/review`,
      JSON.stringify({
        decision: 'APPROVED',
        note: 'Approved during mixed load test',
      }),
      {
        headers: {
          Authorization: `Bearer ${fixture.lecturerToken}`,
          'Content-Type': 'application/json',
        },
        tags: { endpoint: 'review-resolution' },
      },
    );
    reviewResolutionSent.add(1);
    reviewResolutionDuration.add(Date.now() - startedAt);
    check(response, {
      'review attempt is approved': (result) => {
        if (result.status !== 200 && result.status !== 201) return false;
        try {
          return result.json().success === true;
        } catch (_) {
          return false;
        }
      },
    });
  }
}
