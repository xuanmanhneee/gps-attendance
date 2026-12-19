import { validGrants, isActingUser } from '@gps-attendance/shared';
import { demoAccess } from '../../src/prisma/seed/demo-access';
it('giữ từng đích, từ chối trùng hoặc quyền không hợp lệ', () => {
  const grants = ['A', 'B'].map((sessionId) => ({
    permission: 'session.read',
    scope: 'assigned',
    sessionId,
  }));
  expect(validGrants(grants)).toBe(true);
  expect(validGrants([...grants, grants[0]])).toBe(false);
  expect(validGrants([{ permission: '*', scope: 'all' }])).toBe(false);
  for (const p of Object.values(demoAccess))
    expect(validGrants(p.grants)).toBe(true);
});
it('nhận mã đại diện nhưng từ chối trường tự khai quyền nội bộ', () => {
  expect(isActingUser({ subject: 'SV001' })).toBe(true);
  expect(isActingUser({ subject: 'SV001', role: 'admin' })).toBe(false);
});
