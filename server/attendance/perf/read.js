import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import { Trend } from 'k6/metrics';
import exec from 'k6/execution';

const fixture = JSON.parse(open('/data/load-data.json'));
const users = new SharedArray('read-test users', () => fixture.users);
const virtualUsers = Number(__ENV.READ_VUS || 100);
const duration = __ENV.LOAD_DURATION || '30s';
const sessionReadDuration = new Trend('session_read_duration_ms');

export const options = {
  scenarios: {
    session_reads: {
      executor: 'constant-vus',
      vus: virtualUsers,
      duration,
    },
  },
  thresholds: {
    'http_req_failed{endpoint:session-read}': ['rate==0'],
    checks: ['rate==1'],
  },
};

export default function () {
  const user = users[(exec.vu.idInTest - 1) % users.length];
  const response = http.get(
    `${__ENV.API_URL}/v0/attendance-sessions/${user.sessionId || fixture.sessionId}`,
    {
      headers: { Authorization: `Bearer ${fixture.lecturerToken}` },
      tags: { endpoint: 'session-read' },
    },
  );
  sessionReadDuration.add(response.timings.duration);
  check(response, {
    'session read returns its identifier': (result) => {
      if (result.status !== 200) return false;
      try {
        const body = result.json();
        return (
          body.success === true &&
          body.data.id === (user.sessionId || fixture.sessionId)
        );
      } catch (_) {
        return false;
      }
    },
  });
}
