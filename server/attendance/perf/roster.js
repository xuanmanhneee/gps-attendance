import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';

const fixture = JSON.parse(open('/data/load-data.json'));
const virtualUsers = Number(__ENV.ROSTER_VUS || 5);
const duration = __ENV.LOAD_DURATION || '30s';
const rosterReadDuration = new Trend('roster_read_duration_ms');

export const options = {
  scenarios: {
    roster_reads: {
      executor: 'constant-vus',
      vus: virtualUsers,
      duration,
    },
  },
  thresholds: {
    'http_req_failed{endpoint:roster-read}': ['rate==0'],
    'http_req_duration{endpoint:roster-read}': ['p(95)<1000'],
    checks: ['rate==1'],
  },
};

export default function () {
  const response = http.get(
    `${__ENV.API_URL}/v0/attendance-sessions/${fixture.sessionId}/live-attendance`,
    {
      headers: { Authorization: `Bearer ${fixture.lecturerToken}` },
      tags: { endpoint: 'roster-read' },
    },
  );
  rosterReadDuration.add(response.timings.duration);
  check(response, {
    'live roster returns the complete prepared list': (result) => {
      if (result.status !== 200) return false;
      try {
        const body = result.json();
        return (
          body.success === true &&
          body.data.records.length === fixture.users.length
        );
      } catch (_) {
        return false;
      }
    },
  });
}
