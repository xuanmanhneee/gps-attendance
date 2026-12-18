import {
  isPermissionGrant,
  type PermissionGrant,
} from '@gps-attendance/shared';

export const defaultRoles = [
  {
    id: 'admin',
    name: 'admin',
    permissions: [
      'dashboard.login',
      'account.create',
      'account.read',
      'role.read',
      'role.manage',
      'role.assign',
    ],
    grants: [
      ...['session.mine', 'user.update', 'user.read'].map((permission) => ({
        permission,
        scope: 'own',
      })),
      ...[
        'analytics.read',
        'audit.read',
        'device.read',
        'device.request.read',
        'device.request.decide',
        'device.trust',
        'device.replace',
        'device.reset',
        'risk.alerts',
        'risk.read',
        'risk.confirm',
        'risk.dismiss',
        'risk.clear',
        'risk.lock',
        'risk.unlock',
        'operations.read',
        'session.list',
        'session.listByCreator',
        'session.read',
        'unit.read',
        'unit.preview',
        'unit.delete',
        'unit.create',
        'unit.update',
        'user.list',
        'user.assignUnit',
        'user.read',
        'roster.preview',
      ].map((permission) => ({ permission, scope: 'all' })),
    ],
  },
  {
    id: 'organizer',
    name: 'organizer',
    permissions: ['dashboard.login'],
    grants: [
      ...[
        'session.mine',
        'user.update',
        'user.read',
        'analytics.read',
        'audit.read',
        'review.history',
        'review.read',
        'review.decide',
        'device.trustFromReview',
        'risk.alerts',
        'risk.readSession',
        'risk.refer',
        'place.read',
        'place.create',
        'place.update',
        'session.create',
        'session.cancel',
        'session.live',
        'session.qr',
        'session.finalize',
        'session.update',
        'session.list',
        'record.correct',
        'session.read',
        'roster.criteria',
        'tag.create',
        'tag.read',
        'tag.members',
        'tag.assign',
        'tag.unassign',
        'tag.delete',
      ].map((permission) => ({ permission, scope: 'own' })),
      ...[
        'device.read',
        'device.trust',
        'device.reset',
        'session.list',
        'unit.read',
        'user.list',
        'user.read',
        'roster.preview',
      ].map((permission) => ({ permission, scope: 'all' })),
    ],
  },
  {
    id: 'participant',
    name: 'participant',
    permissions: ['mobile.login'],
    grants: [
      ...[
        'session.mine',
        'user.update',
        'user.read',
        'attendance.checkin',
        'device.register',
        'device.read',
        'device.request.read',
        'device.request.create',
        'device.request.cancel',
        'risk.read',
        'risk.explain',
        'notice.read',
        'notice.ack',
      ].map((permission) => ({ permission, scope: 'own' })),
    ],
  },
];

export function combineAccess(
  memberships: {
    id: string;
    permissions: string[];
    grants: unknown;
  }[],
) {
  const permissions = new Set<string>();
  const grants = new Map<string, PermissionGrant>();
  for (const group of memberships) {
    if (
      !Array.isArray(group.grants) ||
      !group.grants.every(isPermissionGrant)
    ) {
      throw new Error('Invalid grants');
    }
    for (const grant of group.grants) {
      const key = JSON.stringify([
        grant.permission,
        grant.scope,
        grant.sessionId,
        grant.unitId,
      ]);
      grants.set(key, grant);
    }
    for (const code of group.permissions) permissions.add(code);
  }

  return { permissions: [...permissions], grants: [...grants.values()] };
}
