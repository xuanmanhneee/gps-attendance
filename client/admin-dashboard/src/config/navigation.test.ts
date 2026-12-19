import assert from 'node:assert/strict';
import test from 'node:test';
import type { DashboardUser } from '../context/auth-context-value.ts';
import { canVisit, getDefaultRoute, getNavigation } from './navigation.ts';

const user: DashboardUser = {
  fullname: 'Test',
  code: 'U',
  permissions: [],
  readPermissions: false,
  managePermissions: false,
  assignPermissions: false,
  createAccount: false,
  auditAll: false,
  devicesAll: false,
  riskAll: false,
  listOwn: false,
};

test('không có quyền thì không có menu hay trang quản trị mặc định', () => {
  assert.deepEqual(getNavigation(user), []);
  assert.equal(getDefaultRoute(user), '/login');
  assert.equal(canVisit(user, '/DASHBOARD/'), false);
});

test('tách quyền xem, tạo và sửa phiên kể cả khi mở URL trực tiếp', () => {
  const reader: DashboardUser = {
    ...user,
    permissions: ['session.list', 'session.read'],
  };
  assert.equal(getDefaultRoute(reader), '/sessions');
  assert.equal(canVisit(reader, '/sessions/2'), true);
  assert.equal(canVisit(reader, '/sessions/new/'), false);
  assert.equal(canVisit(reader, '/sessions/2/edit'), false);
  assert.equal(
    canVisit({ ...user, permissions: ['session.create'] }, '/sessions/new'),
    true,
  );
});

test('quyền cá nhân không mở trang quản lý thiết bị và rủi ro', () => {
  const own: DashboardUser = {
    ...user,
    permissions: ['device.read', 'risk.read'],
  };
  assert.deepEqual(getNavigation(own), []);
  const mixed = { ...own, devicesAll: true, createAccount: true };
  assert.deepEqual(
    getNavigation(mixed).map((item) => item.id),
    ['adminManagement', 'devices'],
  );
});
