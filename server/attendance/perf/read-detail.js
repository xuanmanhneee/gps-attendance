import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';

const fixture = JSON.parse(open('/data/load-data.json'));
const sessionId = Number(__ENV.SESSION_ID || fixture.sessionId);
const virtualUsers = Number(__ENV.READ_VUS || 1);
const duration = __ENV.LOAD_DURATION || '30s';
const sessionDetailDuration = new Trend('session_detail_read_duration_ms');

if (!Number.isSafeInteger(sessionId) || sessionId < 1) {
  throw new Error('SESSION_ID must be a positive integer');
}

export const options = {
  scenarios: {
    session_detail_reads: {
      executor: 'constant-vus',
      vus: virtualUsers,
      duration,
    },
  },
  thresholds: {
    'http_req_failed{endpoint:session-detail}': ['rate==0'],
    checks: ['rate==1'],
  },
};

export default function () {
  const response = http.get(
    `${__ENV.API_URL}/v0/attendance-sessions/${sessionId}/detail`,
    {
      headers: { Authorization: `Bearer ${fixture.lecturerToken}` },
      tags: { endpoint: 'session-detail' },
    },
  );
  sessionDetailDuration.add(response.timings.duration);
  check(response, {
    'session detail returns its identifier': (result) => {
      if (result.status !== 200) return false;
      try {
        const body = result.json();
        return body.success === true && body.data.id === sessionId;
      } catch (_) {
        return false;
      }
    },
  });
}
