import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';
import rateCheckIn, { handleSummary, users } from './rate.js';
import {
  adminReads,
  adminReadVus,
  participantReads,
  participantReadVus,
  readDuration,
} from './read-api.js';

const fixture = JSON.parse(open('/data/load-meta.json'));
const ratePerSecond = Number(__ENV.RATE_PER_SEC || 150);
const durationSeconds = Number(__ENV.RATE_DURATION_SECONDS || 60);
const expectedRequests = ratePerSecond * durationSeconds;
const p95Ms = Number(__ENV.P95_MS || 250);
const readGroup = __ENV.MIXED_READ_GROUP || 'all';
const preAllocatedVUs = Number(
  __ENV.PRE_ALLOCATED_VUS || Math.min(users.length, ratePerSecond),
);
const organizerPollVus = Number(__ENV.MIXED_ORGANIZER_POLL_VUS || 5);
const rosterDetailVus = Number(__ENV.MIXED_ROSTER_DETAIL_VUS || 5);
const organizerPollInterval = Number(
  __ENV.MIXED_ORGANIZER_POLL_INTERVAL_SECONDS || 2,
);
const rosterDetailInterval = Number(
  __ENV.MIXED_ROSTER_DETAIL_INTERVAL_SECONDS || 2,
);
const organizerDashboardDuration = new Trend(
  'organizer_dashboard_duration_ms',
);
const rosterReadDuration = new Trend('roster_read_duration_ms');
const sessionDetailDuration = new Trend('session_detail_duration_ms');
const durationMetrics = {
  'organizer-dashboard': organizerDashboardDuration,
  'roster-read': rosterReadDuration,
  'session-detail': sessionDetailDuration,
};
if (!['all', 'polling', 'participant', 'admin'].includes(readGroup)) {
  throw new Error(
    'MIXED_READ_GROUP must be all, polling, participant, or admin',
  );
}

if (!Number.isSafeInteger(ratePerSecond) || ratePerSecond < 1) {
  throw new Error('RATE_PER_SEC must be a positive integer');
}
if (!Number.isSafeInteger(durationSeconds) || durationSeconds < 1) {
  throw new Error('RATE_DURATION_SECONDS must be a positive integer');
}
if (!Number.isFinite(p95Ms) || p95Ms <= 0) {
  throw new Error('P95_MS must be a positive number');
}
if (
  !Number.isSafeInteger(preAllocatedVUs) ||
  preAllocatedVUs < ratePerSecond ||
  preAllocatedVUs > users.length
) {
  throw new Error(
    `PRE_ALLOCATED_VUS must be between RATE_PER_SEC (${ratePerSecond}) and fixture users (${users.length})`,
  );
}
for (const [name, value] of Object.entries({
  MIXED_ORGANIZER_POLL_VUS: organizerPollVus,
  MIXED_ROSTER_DETAIL_VUS: rosterDetailVus,
  MIXED_ORGANIZER_POLL_INTERVAL_SECONDS: organizerPollInterval,
  MIXED_ROSTER_DETAIL_INTERVAL_SECONDS: rosterDetailInterval,
})) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
}
if (users.length < expectedRequests) {
  throw new Error(
    `Mixed read-write scenario needs ${expectedRequests} unique check-in users; fixture has ${users.length}`,
  );
}
if (!fixture.lecturerToken || !fixture.sessionId) {
  throw new Error('Load fixture is missing organizer or session data');
}

const readOrganizer = (path, tag, validate) => {
  const response = http.get(`${__ENV.API_URL}${path}`, {
    headers: { Authorization: `Bearer ${fixture.lecturerToken}` },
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

const scenarios = {
  check_in: {
    executor: 'constant-arrival-rate',
    rate: ratePerSecond,
    timeUnit: '1s',
    duration: `${durationSeconds}s`,
    preAllocatedVUs,
    maxVUs: users.length,
    exec: 'checkIn',
  },
};
if (readGroup === 'all' || readGroup === 'polling') {
  scenarios.organizer_dashboard = {
    executor: 'constant-vus',
    vus: organizerPollVus,
    duration: readDuration,
    exec: 'organizerDashboard',
  };
  scenarios.roster_and_detail = {
    executor: 'constant-vus',
    vus: rosterDetailVus,
    duration: readDuration,
    exec: 'rosterAndDetail',
  };
}
if (readGroup === 'all' || readGroup === 'participant') {
  scenarios.participant_reads = {
    executor: 'constant-vus',
    vus: participantReadVus,
    duration: readDuration,
    exec: 'participantReads',
  };
}
if (readGroup === 'all' || readGroup === 'admin') {
  scenarios.admin_reads = {
    executor: 'constant-vus',
    vus: adminReadVus,
    duration: readDuration,
    exec: 'adminReads',
  };
}

export const options = {
  scenarios,
  thresholds: {
    'http_req_duration{endpoint:check-in}': [`p(95)<${p95Ms}`],
    'http_req_failed{endpoint:check-in}': ['rate==0'],
    'http_req_failed{endpoint:organizer-dashboard}': ['rate==0'],
    'http_req_failed{endpoint:roster-read}': ['rate==0'],
    'http_req_failed{endpoint:session-detail}': ['rate==0'],
    'http_req_failed{endpoint:participant-profile}': ['rate==0'],
    'http_req_failed{endpoint:participant-sessions}': ['rate==0'],
    'http_req_failed{endpoint:participant-summary}': ['rate==0'],
    'http_req_failed{endpoint:participant-records}': ['rate==0'],
    'http_req_failed{endpoint:participant-events}': ['rate==0'],
    'http_req_failed{endpoint:admin-sessions}': ['rate==0'],
    'http_req_failed{endpoint:admin-student-history}': ['rate==0'],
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
  noConnectionReuse: false,
};

export function checkIn() {
  rateCheckIn();
}

export function organizerDashboard() {
  readOrganizer(
    `/v0/attendance-sessions/${fixture.sessionId}/live-attendance`,
    'organizer-dashboard',
    (data) =>
      Array.isArray(data.records) && data.records.length === users.length,
  );
  sleep(organizerPollInterval);
}

export function rosterAndDetail() {
  readOrganizer(
    `/v0/attendance-sessions/${fixture.sessionId}/live-attendance`,
    'roster-read',
    (data) =>
      Array.isArray(data.records) && data.records.length === users.length,
  );
  readOrganizer(
    `/v0/attendance-sessions/${fixture.sessionId}/detail`,
    'session-detail',
    (data) => data.id === fixture.sessionId,
  );
  sleep(rosterDetailInterval);
}

export { adminReads, handleSummary, participantReads };
