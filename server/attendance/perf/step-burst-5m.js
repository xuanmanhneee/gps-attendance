import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter, Trend } from 'k6/metrics';
import exec from 'k6/execution';

// Kiểm thử bùng nổ bậc thang trong 5 phút (300s): 5 -> 10 -> 20 -> 40 -> 50 -> 100 -> 150 -> 200 req/s.
// Tự gắn nhãn theo từng bậc để đo chính xác P50 / P95 / P99 và tỷ lệ lỗi tại từng mức tải.

const fixture = JSON.parse(open('/data/load-meta.json'));
const users = new SharedArray('step-burst users', () => {
  return JSON.parse(open('/data/load-data.json')).users;
});

const STAGE_PLAN = [
  { label: '5rps', target: 5, durationSec: 30 },
  { label: '10rps', target: 10, durationSec: 30 },
  { label: '20rps', target: 20, durationSec: 35 },
  { label: '40rps', target: 40, durationSec: 35 },
  { label: '50rps', target: 50, durationSec: 40 },
  { label: '100rps', target: 100, durationSec: 45 },
  { label: '150rps', target: 150, durationSec: 45 },
  { label: '200rps', target: 200, durationSec: 40 },
];

// Xây bảng mốc thời gian (giây) để phân loại request vào đúng bậc tải.
const STAGE_BOUNDS = [];
let cumulativeSec = 0;
for (const s of STAGE_PLAN) {
  cumulativeSec += s.durationSec;
  STAGE_BOUNDS.push({ ...s, endSec: cumulativeSec });
}

const stageTrends = Object.fromEntries(
  STAGE_PLAN.map((s) => [s.label, new Trend(`stage_${s.label}_duration_ms`)]),
);
const stageSent = Object.fromEntries(
  STAGE_PLAN.map((s) => [s.label, new Counter(`stage_${s.label}_sent`)]),
);
const stageFailed = Object.fromEntries(
  STAGE_PLAN.map((s) => [s.label, new Counter(`stage_${s.label}_failed`)]),
);
const stage503 = Object.fromEntries(
  STAGE_PLAN.map((s) => [s.label, new Counter(`stage_${s.label}_http503`)]),
);

const totalSent = new Counter('burst_total_sent');
const totalAccepted = new Counter('burst_total_accepted');
const total503 = new Counter('burst_total_503');
const totalErrors = new Counter('burst_total_errors');

const preAllocatedVUs = Number(__ENV.PRE_ALLOCATED_VUS || 120);
const maxVUs = Number(__ENV.MAX_VUS || 600);
const discardResponseBodies =
  String(__ENV.DISCARD_RESPONSE_BODIES || 'true').toLowerCase() === 'true';

export const options = {
  scenarios: {
    step_burst_5m: {
      executor: 'ramping-arrival-rate',
      startRate: 5,
      timeUnit: '1s',
      preAllocatedVUs,
      maxVUs,
      stages: STAGE_PLAN.map((s) => ({
        target: s.target,
        duration: `${s.durationSec}s`,
      })),
    },
  },
  thresholds: {
    'http_req_duration{endpoint:check-in}': ['p(95)<500', 'p(99)<1000'],
    'http_req_failed{endpoint:check-in}': ['rate<0.01'],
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

export function setup() {
  return { testStartMs: Date.now() };
}

function currentStageLabel(testStartMs) {
  const elapsedSec = (Date.now() - testStartMs) / 1000;
  for (const bound of STAGE_BOUNDS) {
    if (elapsedSec <= bound.endSec) return bound.label;
  }
  return STAGE_BOUNDS[STAGE_BOUNDS.length - 1].label;
}

export default function (data) {
  const index = exec.scenario.iterationInTest;
  const user = users[index];
  if (!user) throw new Error(`Missing unique fixture user at index ${index}`);

  const stageLabel = currentStageLabel(data.testStartMs);
  const sessionId = user.sessionId || fixture.sessionId;
  const response = http.post(
    `${__ENV.API_URL}/v0/attendance/check-in`,
    JSON.stringify({
      sessionId,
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
        'Idempotency-Key': `burst5m-${sessionId}-${user.deviceId}-${__VU}-${__ITER}`,
      },
      timeout: '10s',
      tags: { endpoint: 'check-in', stage: stageLabel },
    },
  );

  totalSent.add(1);
  stageSent[stageLabel].add(1);
  stageTrends[stageLabel].add(response.timings.duration);

  const ok = response.status === 200;
  if (ok) {
    totalAccepted.add(1);
  } else {
    totalErrors.add(1);
    stageFailed[stageLabel].add(1);
    if (response.status === 503) {
      total503.add(1);
      stage503[stageLabel].add(1);
    }
  }
  check(response, { 'burst check-in 200': () => ok });
}

export function handleSummary(data) {
  const stages = STAGE_PLAN.map((s) => {
    const sent = data.metrics[`stage_${s.label}_sent`]?.values?.count ?? 0;
    const failed = data.metrics[`stage_${s.label}_failed`]?.values?.count ?? 0;
    const http503 = data.metrics[`stage_${s.label}_http503`]?.values?.count ?? 0;
    const d = data.metrics[`stage_${s.label}_duration_ms`]?.values ?? {};
    return {
      stage: s.label,
      durationSec: s.durationSec,
      sent,
      failed,
      http503,
      errRatePct: sent > 0 ? Math.round((failed / sent) * 10000) / 100 : 0,
      avgMs: d.avg !== undefined ? Math.round(d.avg * 100) / 100 : 0,
      p50Ms: d['p(50)'] !== undefined ? Math.round(d['p(50)'] * 100) / 100 : 0,
      p95Ms: d['p(95)'] !== undefined ? Math.round(d['p(95)'] * 100) / 100 : 0,
      p99Ms: d['p(99)'] !== undefined ? Math.round(d['p(99)'] * 100) / 100 : 0,
      maxMs: d.max !== undefined ? Math.round(d.max * 100) / 100 : 0,
    };
  });
  const summary = {
    totalSent: data.metrics.burst_total_sent?.values?.count ?? 0,
    totalAccepted: data.metrics.burst_total_accepted?.values?.count ?? 0,
    totalErrors: data.metrics.burst_total_errors?.values?.count ?? 0,
    total503: data.metrics.burst_total_503?.values?.count ?? 0,
    droppedIterations: data.metrics.dropped_iterations?.values?.count ?? 0,
    overallP95Ms:
      data.metrics['http_req_duration{endpoint:check-in}']?.values?.['p(95)'],
    overallP99Ms:
      data.metrics['http_req_duration{endpoint:check-in}']?.values?.['p(99)'],
    stages,
  };
  return {
    '/results/step-burst-5m-summary.json': `${JSON.stringify(data, null, 2)}\n`,
    stdout: `STEP_BURST_5M_SUMMARY=${JSON.stringify(summary)}\n`,
  };
}
