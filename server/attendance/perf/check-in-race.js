import http from 'k6/http';
import { check } from 'k6';

const fixture = JSON.parse(open('/data/load-data.json'));
if (fixture.users.length < 4) throw new Error('Prepare at least four users');

const replayConcurrency = Number(__ENV.RACE_CONCURRENCY || 20);
if (!Number.isSafeInteger(replayConcurrency) || replayConcurrency < 2) {
  throw new Error('RACE_CONCURRENCY must be an integer >= 2');
}

export const options = {
  vus: 1,
  iterations: 1,
  thresholds: { checks: ['rate==1'] },
};

function requestFor(user, deviceId, options = {}) {
  const headers = {
    Authorization: `Bearer ${user.token}`,
    'Content-Type': 'application/json',
  };
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }
  return [
    'POST',
    `${__ENV.API_URL}/v0/attendance/check-in`,
    JSON.stringify({
      sessionId: fixture.sessionId,
      location: {
        latitude: options.latitude ?? fixture.latitude,
        longitude: options.longitude ?? fixture.longitude,
        accuracy: options.accuracy ?? 10,
        timestamp: options.timestamp ?? Date.now(),
        isMockLocation: false,
      },
      device: {
        deviceId,
        platform: 'android',
        model: 'Race test device',
      },
      integrity: {
        integrityToken:
          __ENV.LOAD_INTEGRITY_TOKEN || 'gps-attendance-loadtest-attestation',
      },
    }),
    {
      headers,
      tags: { endpoint: 'check-in-race', scenario: options.scenario || 'race' },
    },
  ];
}

function outcome(response) {
  const body = response.json();
  if (body.success) return body.data.status;
  return body.code;
}

export default function () {
  // 1. Hai sinh viên khác nhau cạnh tranh cùng một thiết bị (dùng deviceId đã gắn của user[0]).
  const sharedDevice = fixture.users[0].deviceId;
  const differentUsers = http.batch([
    requestFor(fixture.users[0], sharedDevice, {
      idempotencyKey: `race-shared-0-${fixture.sessionId}`,
      scenario: 'shared-device',
    }),
    requestFor(fixture.users[1], sharedDevice, {
      idempotencyKey: `race-shared-1-${fixture.sessionId}`,
      scenario: 'shared-device',
    }),
  ]);
  const deviceOutcomes = differentUsers.map(outcome).sort();
  check(deviceOutcomes, {
    'one student per device': (values) =>
      values.includes('VALID') &&
      values.filter((value) => value === 'VALID').length === 1 &&
      values.every(
        (value) =>
          value === 'VALID' ||
          value === 'REJECTED' ||
          value === 'DUPLICATE_DEVICE' ||
          value === 'ATTENDANCE_CHECK_IN_DUPLICATE_DEVICE',
      ),
  });

  // 2. Cùng một sinh viên gửi đồng thời 2 request (2 Idempotency-Key khác nhau) trên đúng thiết bị đã gắn.
  const sameUser = http.batch([
    requestFor(fixture.users[2], fixture.users[2].deviceId, {
      idempotencyKey: `race-user-2a-${fixture.sessionId}`,
      scenario: 'same-user',
    }),
    requestFor(fixture.users[2], fixture.users[2].deviceId, {
      idempotencyKey: `race-user-2b-${fixture.sessionId}`,
      timestamp: Date.now() + 100,
      scenario: 'same-user',
    }),
  ]);
  const userOutcomes = sameUser.map(outcome).sort();
  check(userOutcomes, {
    'one check-in per student': (values) =>
      JSON.stringify(values) ===
        JSON.stringify(['ALREADY_CHECKED_IN', 'VALID']) ||
      JSON.stringify(values) ===
        JSON.stringify(['ATTENDANCE_CHECK_IN_ALREADY_CHECKED_IN', 'VALID']),
  });

  // 3. Race idempotency: nhiều request đồng thời cùng user/session/key/payload.
  const idempotentKey = `race-idem-${fixture.sessionId}`;
  const idempotentDevice = fixture.users[3].deviceId;
  const fixedTimestamp = Date.now();
  const idempotentBatch = Array.from({ length: replayConcurrency }, () =>
    requestFor(fixture.users[3], idempotentDevice, {
      idempotencyKey: idempotentKey,
      timestamp: fixedTimestamp,
      scenario: 'idempotent-replay',
    }),
  );
  const replayResponses = http.batch(idempotentBatch);
  const replayOutcomes = replayResponses.map(outcome);
  check(replayOutcomes, {
    'idempotent replay has no 5xx and at least one VALID': (values) =>
      replayResponses.every((response) => response.status < 500) &&
      values.includes('VALID') &&
      values.every(
        (value) =>
          value === 'VALID' ||
          value === 'ATTENDANCE_CHECK_IN_IDEMPOTENCY_IN_PROGRESS',
      ),
  });

  // 4. Cùng Idempotency-Key nhưng payload khác phải bị từ chối rõ ràng.
  const mismatchResponse = http.batch([
    requestFor(fixture.users[3], idempotentDevice, {
      idempotencyKey: idempotentKey,
      timestamp: fixedTimestamp + 1_000,
      scenario: 'idempotent-mismatch',
    }),
  ])[0];
  check(mismatchResponse, {
    'idempotency payload mismatch is rejected': (response) =>
      response.status === 409 &&
      response.json().code === 'ATTENDANCE_CHECK_IN_IDEMPOTENCY_KEY_REUSED',
  });
}
