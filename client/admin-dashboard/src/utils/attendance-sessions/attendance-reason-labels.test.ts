import assert from 'node:assert/strict';
import test from 'node:test';

import {
  UNKNOWN_ATTENDANCE_REASON_FALLBACK,
  formatAdminAttendanceReason,
  groupAttemptsByStudent,
} from './attendance-reason-labels.ts';
import { resolveProtectedRouteRedirect } from '../../routes/auth-redirect.ts';
import { buildPlatformCapabilities } from '../../../../mobile-client/src/constants/platform-capability-matrix.ts';
import {
  MOBILE_UNKNOWN_REASON_FALLBACK,
  resolveMobileAttendanceReasonLabel,
} from '../../../../mobile-client/src/constants/attendance-reason-labels.ts';

test('formatAdminAttendanceReason dịch đủ mã quan trọng và fallback thân thiện khi gặp mã lạ', () => {
  assert.match(formatAdminAttendanceReason('UNCERTAIN_BOUNDARY'), /vùng biên/i);
  assert.match(
    formatAdminAttendanceReason('DEVICE_ATTESTATION_WAIVED_BY_ADMIN'),
    /miễn attestation/i,
  );
  assert.match(formatAdminAttendanceReason('BLE_VERIFIED'), /beacon/i);
  assert.match(formatAdminAttendanceReason('IMPOSSIBLE_TRAVEL'), /di chuyển/i);

  const fallback = formatAdminAttendanceReason('FUTURE_UNKNOWN_RULE_CODE');
  assert.equal(fallback, UNKNOWN_ATTENDANCE_REASON_FALLBACK);
  assert.doesNotMatch(fallback, /FUTURE_UNKNOWN_RULE_CODE/);
});

test('resolveMobileAttendanceReasonLabel dịch đủ mã quan trọng và không lộ enum thô', () => {
  assert.match(
    resolveMobileAttendanceReasonLabel('UNCERTAIN_BOUNDARY'),
    /vùng biên/i,
  );
  assert.match(
    resolveMobileAttendanceReasonLabel('DEVICE_ATTESTATION_WAIVED_BY_ADMIN'),
    /miễn/i,
  );
  assert.match(
    resolveMobileAttendanceReasonLabel('IMPOSSIBLE_TRAVEL'),
    /di chuyển/i,
  );

  const fallback = resolveMobileAttendanceReasonLabel('SOME_NEW_SERVER_CODE');
  assert.equal(fallback, MOBILE_UNKNOWN_REASON_FALLBACK);
  assert.doesNotMatch(fallback, /SOME_NEW_SERVER_CODE/);
});

test('groupAttemptsByStudent gom nhóm theo (sessionId, userCode) kèm trạng thái AttendanceRecord', () => {
  const grouped = groupAttemptsByStudent(
    42,
    [
      { id: 103, userCode: '2310001', userFullname: 'Nguyễn Văn A' },
      { id: 102, userCode: '2310002', userFullname: 'Trần Thị B' },
      { id: 101, userCode: '2310001', userFullname: 'Nguyễn Văn A' },
      { id: 100, userCode: '2399999', userFullname: 'Lê Văn C' },
    ],
    [
      { user: { code: '2310001' }, status: 'present' },
      { user: { code: '2310002' }, status: 'absent' },
    ],
  );

  assert.equal(grouped.length, 3);
  assert.equal(grouped[0].key, '42:2310001');
  assert.equal(grouped[0].recordStatus, 'present');
  assert.deepEqual(
    grouped[0].attempts.map((a) => a.id),
    [103, 101],
  );
  assert.equal(grouped[1].recordStatus, 'absent');
  assert.equal(grouped[2].recordStatus, null);
});

test('resolveProtectedRouteRedirect khóa tài khoản mustChangePassword đúng trên mọi nhánh', () => {
  assert.equal(resolveProtectedRouteRedirect(null, false), '/login');
  assert.equal(
    resolveProtectedRouteRedirect({ mustChangePassword: true }, false),
    '/change-password',
  );
  assert.equal(
    resolveProtectedRouteRedirect({ mustChangePassword: true }, true),
    null,
  );
  assert.equal(
    resolveProtectedRouteRedirect({ mustChangePassword: false }, true),
    '/dashboard',
  );
  assert.equal(
    resolveProtectedRouteRedirect({ mustChangePassword: false }, false),
    null,
  );
});

test('buildPlatformCapabilities trả ma trận đúng cho Web, Expo Go và Native Build', () => {
  const web = buildPlatformCapabilities('web', false);
  assert.equal(web.gpsCheckIn.supported, true);
  assert.equal(web.bleScan.supported, false);
  assert.equal(web.bleBroadcast.supported, false);
  assert.equal(web.deviceAttestation.supported, false);

  const expoGo = buildPlatformCapabilities('expo-go', false);
  assert.equal(expoGo.qrCheckIn.supported, true);
  assert.equal(expoGo.bleScan.supported, false);
  assert.equal(expoGo.bleBroadcast.supported, false);
  assert.equal(expoGo.deviceAttestation.supported, false);

  const nativeNoBle = buildPlatformCapabilities('native', false);
  assert.equal(nativeNoBle.bleScan.supported, false);
  assert.equal(nativeNoBle.bleBroadcast.supported, false);
  assert.equal(nativeNoBle.deviceAttestation.supported, true);

  const nativeWithBle = buildPlatformCapabilities('native', true);
  assert.equal(nativeWithBle.bleScan.supported, true);
  assert.equal(nativeWithBle.bleBroadcast.supported, true);
  assert.equal(nativeWithBle.deviceAttestation.supported, true);
});
