import { it } from 'node:test';
import { expect } from 'expect';
import { combineAccess, defaultRoles } from './permissions';

it('hợp quyền không mở rộng phạm vi, bỏ trùng và giữ nguyên từng đích', () => {
  const [admin, organizer, participant] = defaultRoles;
  const access = combineAccess([admin, organizer, participant]);
  expect(access.permissions).toContain('mobile.login');
  expect(access.permissions).toContain('dashboard.login');
  expect(
    access.grants.filter((g) => g.permission === 'session.update'),
  ).toEqual([{ permission: 'session.update', scope: 'own' }]);
  expect(
    access.grants.filter((g) => g.permission === 'session.list'),
  ).toHaveLength(2);
  const groups = ['A', 'B'].map((sessionId) => ({
    id: sessionId,
    permissions: [],
    grants: [{ permission: 'session.read', scope: 'assigned', sessionId }],
  }));
  expect(combineAccess(groups).grants).toEqual(
    groups.flatMap((group) => group.grants),
  );
});

it('không suy quyền từ tên nhóm hay giữ quyền v0 sau khi thu hồi grant', () => {
  const [admin] = defaultRoles;
  expect(combineAccess([{ ...admin, grants: [] }]).grants).toEqual([]);
  expect(combineAccess([]).grants).toEqual([]);
  expect(() =>
    combineAccess([{ ...admin, grants: [{ permission: '*', scope: 'all' }] }]),
  ).toThrow();
});
