import { signedRequest } from './signed-request.js';
import http from 'k6/http';
import { check } from 'k6';

const fixture = JSON.parse(open('/data/load-data.json'));
if (fixture.users.length < 3) throw new Error('Prepare at least three users');

export const options = {
  vus: 1,
  iterations: 1,
  thresholds: { checks: ['rate==1'] },
};

function outcome(response) {
  const body = response.json();
  if (body.success) return body.data.status;
  return body.code;
}

export default async function () {
  const [first, second, third] = fixture.users;
  // Cả hai tài khoản phải được duyệt trước khi kiểm tra tranh chấp cùng khóa.
  const shared = http
    .request(...(await signedRequest(fixture, second, first, true)))
    .json().data;
  const trusted = http.patch(
    `${__ENV.API_URL}/v0/admin/devices/${shared.id}/trust`,
    JSON.stringify({ trustStatus: 'TRUSTED' }),
    {
      headers: {
        Authorization: `Bearer ${fixture.organizer.token}`,
        'Content-Type': 'application/json',
      },
    },
  );
  if (trusted.status !== 200) throw new Error('Cannot prepare shared device');
  const differentUsers = http.batch([
    await signedRequest(fixture, first),
    await signedRequest(fixture, second, first),
  ]);
  const deviceOutcomes = differentUsers.map(outcome).sort();
  check(deviceOutcomes, {
    'one student per device': (values) =>
      JSON.stringify(values) === JSON.stringify(['REJECTED', 'VALID']),
  });
  check(differentUsers, {
    'duplicate device reason': (responses) =>
      responses.some(
        (response) => response.json().data?.reasons?.[0] === 'DUPLICATE_DEVICE',
      ),
  });

  const sameUser = http.batch([
    await signedRequest(fixture, third),
    await signedRequest(fixture, third),
  ]);
  check(sameUser.map(outcome), {
    'one check-in per student': (values) =>
      values.filter((v) => v === 'VALID').length === 1 &&
      values.some(
        (v) => v === 'ATTENDANCE_REVIEW_ALREADY_CHECKED_IN' || v === 'REJECTED',
      ),
  });
}
