import http from 'k6/http';
import { check, sleep } from 'k6';
import exec from 'k6/execution';
import { Trend } from 'k6/metrics';
import { users } from './rate.js';

const fixture = JSON.parse(open('/data/load-meta.json'));
export const participantReadVus = Number(__ENV.MIXED_READ_API_VUS || 20);
export const adminReadVus = Number(__ENV.MIXED_ADMIN_READ_VUS || 5);
export const readDuration = __ENV.LOAD_DURATION || '30s';
const participantInterval = Number(
  __ENV.MIXED_READ_INTERVAL_SECONDS || 1,
);
const adminInterval = Number(__ENV.MIXED_ADMIN_READ_INTERVAL_SECONDS || 2);
const durationMetrics = {
  'participant-profile': new Trend('participant_profile_duration_ms'),
  'participant-sessions': new Trend('participant_sessions_duration_ms'),
  'participant-summary': new Trend('participant_summary_duration_ms'),
  'participant-records': new Trend('participant_records_duration_ms'),
  'participant-events': new Trend('participant_events_duration_ms'),
  'admin-sessions': new Trend('admin_sessions_duration_ms'),
  'admin-student-history': new Trend('admin_student_history_duration_ms'),
};

for (const [name, value] of Object.entries({
  MIXED_READ_API_VUS: participantReadVus,
  MIXED_ADMIN_READ_VUS: adminReadVus,
  MIXED_READ_INTERVAL_SECONDS: participantInterval,
  MIXED_ADMIN_READ_INTERVAL_SECONDS: adminInterval,
})) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
}
if (!fixture.adminToken) {
  throw new Error('Load metadata is missing adminToken; rerun prepare-load');
}

const endpoint = (path) => `${__ENV.API_URL}${path}`;

const read = (path, token, tag, validate) => {
  const response = http.get(endpoint(path), {
    headers: { Authorization: `Bearer ${token}` },
    tags: { endpoint: tag },
  });
  durationMetrics[tag].add(response.timings.duration);
  check(response, {
    [`${tag} returns expected data`]: (result) => {
      if (result.status !== 200) return false;
      try {
        const body = result.json();
        return body.success === true && validate(body.data);
      } catch (_) {
        return false;
      }
    },
  });
};

export const options = {
  scenarios: {
    participant_reads: {
      executor: 'constant-vus',
      vus: participantReadVus,
      duration: readDuration,
      exec: 'participantReads',
    },
    admin_reads: {
      executor: 'constant-vus',
      vus: adminReadVus,
      duration: readDuration,
      exec: 'adminReads',
    },
  },
  thresholds: {
    'http_req_failed{endpoint:participant-profile}': ['rate==0'],
    'http_req_failed{endpoint:participant-sessions}': ['rate==0'],
    'http_req_failed{endpoint:participant-summary}': ['rate==0'],
    'http_req_failed{endpoint:participant-records}': ['rate==0'],
    'http_req_failed{endpoint:participant-events}': ['rate==0'],
    'http_req_failed{endpoint:admin-sessions}': ['rate==0'],
    'http_req_failed{endpoint:admin-student-history}': ['rate==0'],
    checks: ['rate==1'],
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

export function participantReads() {
  const user = users[(exec.vu.idInTest - 1) % users.length];
  const requests = [
    ['/v0/users/me', 'participant-profile', (data) => Boolean(data)],
    [
      '/v0/attendance-sessions/me',
      'participant-sessions',
      (data) => Array.isArray(data),
    ],
    [
      '/v0/attendance/records/summary',
      'participant-summary',
      (data) => Boolean(data),
    ],
    [
      '/v0/attendance/records/mine',
      'participant-records',
      (data) => Array.isArray(data),
    ],
    [
      '/v0/attendance/records/events/mine',
      'participant-events',
      (data) => Array.isArray(data),
    ],
  ];
  for (const [path, tag, validate] of requests) {
    read(path, user.token, tag, validate);
  }
  sleep(participantInterval);
}

export function adminReads() {
  const user = users[(exec.vu.idInTest - 1) % users.length];
  read(
    '/v0/attendance-sessions',
    fixture.adminToken,
    'admin-sessions',
    (data) => Array.isArray(data),
  );
  read(
    `/v0/attendance/records/students/${user.userId}/history`,
    fixture.adminToken,
    'admin-student-history',
    (data) => Array.isArray(data),
  );
  sleep(adminInterval);
}
