import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isDelegation,
  MachinePermissions,
  PermissionErrorCode,
  PermissionScopes,
  type ApiResponse,
  type Delegation,
  type PermissionProfile,
} from '@gps-attendance/shared';

const read = {
  subject: 'U01',
  grants: [{ permission: 'session.read', scope: 'assigned', sessionId: 'S01' }],
} satisfies Delegation;

test('giữ đích từng quyền, chấp nhận backend không dùng role', () => {
  const request: Delegation = {
    ...read,
    grants: [
      ...read.grants,
      { permission: 'analytics.read', scope: 'unit', unitId: 'D01' },
      { permission: 'session.list', scope: 'all' },
      { permission: 'attendance.checkin', scope: 'own' },
    ],
  };
  assert.ok(isDelegation(request));
  const profile: ApiResponse<PermissionProfile> = {
    success: true,
    data: { code: 'U01', fullname: 'An', permissions: ['session.read'] },
  };
  assert.equal(isDelegation(profile.data), false);
  const denied: ApiResponse<never> = {
    success: false,
    code: PermissionErrorCode.FORBIDDEN,
    message: 'Thiếu quyền.',
  };
  assert.equal(denied.code, 'PERMISSION_FORBIDDEN');
});

test('chỉ nhận cặp permission và scope có trong catalog', () => {
  for (const [permission, scopes] of Object.entries(PermissionScopes)) {
    for (const [scope, target] of Object.entries({
      own: {},
      all: {},
      assigned: { sessionId: 'S01' },
      unit: { unitId: 'D01' },
    })) {
      assert.equal(
        isDelegation({
          subject: 'U01',
          grants: [{ permission, scope, ...target }],
        }),
        (scopes as readonly string[]).includes(scope),
        permission + '/' + scope,
      );
    }
  }
});

test('từ chối nguồn tự khai, quyền máy chủ, quyền lạ và phạm vi thiếu hoặc thừa đích', () => {
  const grant = read.grants[0];
  for (const invalid of [
    null,
    {},
    { ...read, role: 'admin' },
    { ...read, source: 'X' },
    { ...read, subject: ' ' },
    { ...read, subject: 'x'.repeat(51) },
    { ...read, grants: [] },
    { ...read, grants: Array(1) },
    { ...read, grants: Array(101).fill(grant) },
  ])
    assert.equal(isDelegation(invalid), false);
  for (const invalid of [
    null,
    ...[
      ...MachinePermissions,
      'role.assign',
      '*',
      'constructor',
      '__proto__',
    ].map((permission) => ({ permission, scope: 'all' })),
    { ...grant, sessionId: '' },
    { ...grant, unitId: 'D01' },
    { ...grant, scope: 'all' },
    { ...grant, scope: 'unit' },
    { permission: 'attendance.checkin', scope: 'all' },
    { permission: 'session.read', scope: 'assigned' },
    { permission: 'analytics.read', scope: 'unit', unitId: 'D01 ' },
  ])
    assert.equal(isDelegation({ ...read, grants: [grant, invalid] }), false);
});
