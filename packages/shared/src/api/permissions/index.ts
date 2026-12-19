export * from '../response/error_codes/integration-error.codes';
export * from '../response/error_codes/permission-error.codes';

export const PermissionScopes = {
  'analytics.read': ['own', 'assigned', 'unit', 'all'],
  'audit.read': ['own', 'all'],
  'attendance.checkin': ['own'],
  'review.history': ['own'],
  'review.read': ['own', 'assigned'],
  'review.decide': ['own', 'assigned'],
  'device.register': ['own'],
  'device.read': ['own', 'all'],
  'device.request.read': ['own', 'all'],
  'device.request.create': ['own'],
  'device.request.cancel': ['own'],
  'device.request.decide': ['all'],
  'device.trust': ['all'],
  'device.trustFromReview': ['own', 'assigned'],
  'device.replace': ['all'],
  'device.reset': ['all'],
  'risk.alerts': ['own', 'all'],
  'risk.read': ['own', 'all'],
  'risk.readSession': ['own'],
  'risk.explain': ['own'],
  'risk.refer': ['own'],
  'risk.confirm': ['all'],
  'risk.dismiss': ['all'],
  'risk.clear': ['all'],
  'risk.lock': ['all'],
  'risk.unlock': ['all'],
  'operations.read': ['all'],
  'place.read': ['own'],
  'place.create': ['own'],
  'place.update': ['own'],
  'notice.read': ['own'],
  'notice.ack': ['own'],
  'session.create': ['own', 'unit'],
  'session.cancel': ['own'],
  'session.live': ['own', 'assigned'],
  'session.qr': ['own', 'assigned'],
  'session.finalize': ['own'],
  'session.update': ['own', 'assigned'],
  'session.list': ['own', 'assigned', 'unit', 'all'],
  'session.listByCreator': ['all'],
  'session.mine': ['own'],
  'record.correct': ['own'],
  'record.read': ['own', 'assigned', 'unit', 'all'],
  'session.read': ['own', 'assigned', 'unit', 'all'],
  'roster.criteria': ['own'],
  'tag.create': ['own'],
  'tag.read': ['own'],
  'tag.members': ['own'],
  'tag.assign': ['own'],
  'tag.unassign': ['own'],
  'tag.delete': ['own'],
  'unit.read': ['unit', 'all'],
  'unit.preview': ['all'],
  'unit.delete': ['all'],
  'unit.create': ['all'],
  'unit.update': ['all'],
  'user.list': ['unit', 'all'],
  'user.update': ['own'],
  'user.read': ['own', 'unit', 'all'],
  'user.assignUnit': ['all'],
  'roster.preview': ['unit', 'all'],
} as const;

export type Permission = keyof typeof PermissionScopes;
export type PermissionScope = (typeof PermissionScopes)[Permission][number];

// Quyền máy chủ chỉ cấp cho kết nối, không được ủy quyền qua grants.
export const MachinePermissions = [
  'integration.units.sync',
  'integration.users.sync',
  'integration.tags.sync',
  'integration.permissions.read',
  'integration.permissions.write',
] as const;
export type MachinePermission = (typeof MachinePermissions)[number];

type Targets = {
  own: { sessionId?: never; unitId?: never };
  assigned: { sessionId: string; unitId?: never };
  unit: { unitId: string; sessionId?: never };
  all: { sessionId?: never; unitId?: never };
};

export type PermissionGrant = {
  [S in PermissionScope]: {
    scope: S;
    permission: {
      [P in Permission]: S extends (typeof PermissionScopes)[P][number]
        ? P
        : never;
    }[Permission];
  } & Targets[S];
}[PermissionScope];

export interface Delegation {
  subject: string;
  grants: PermissionGrant[];
}

export interface AttendanceIdentity {
  code: string;
  fullname: string;
}

export interface PermissionProfile extends AttendanceIdentity {
  permissions: Permission[];
}

export interface ResourcePermissions {
  allowedActions: Permission[];
}

function validId(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    [...value].length <= max &&
    value === value.trim()
  );
}

export function isPermissionGrant(value: unknown): value is PermissionGrant {
  if (!value || typeof value !== 'object') return false;
  const { permission, scope, sessionId, unitId } =
    value as Partial<PermissionGrant>;
  if (
    typeof permission !== 'string' ||
    typeof scope !== 'string' ||
    !Object.prototype.hasOwnProperty.call(PermissionScopes, permission)
  )
    return false;
  const scopes: readonly string[] = PermissionScopes[permission];
  if (!scopes.includes(scope)) return false;

  const keys = Object.keys(value);
  if (!keys.includes('permission') || !keys.includes('scope')) return false;
  if (scope === 'assigned')
    return (
      keys.length === 3 && keys.includes('sessionId') && validId(sessionId, 100)
    );
  if (scope === 'unit')
    return keys.length === 3 && keys.includes('unitId') && validId(unitId, 100);
  return keys.length === 2;
}

// Chỉ kiểm tra JSON. Server vẫn phải xác minh danh tính, giới hạn kết nối và tài nguyên.
export function isDelegation(value: unknown): value is Delegation {
  if (!value || typeof value !== 'object') return false;
  const { subject, grants } = value as Partial<Delegation>;
  const keys = Object.keys(value);
  return (
    keys.length === 2 &&
    keys.includes('subject') &&
    keys.includes('grants') &&
    validId(subject, 50) &&
    Array.isArray(grants) &&
    grants.length > 0 &&
    grants.length <= 100 &&
    Array.from(grants).every(isPermissionGrant)
  );
}

export const LoginPermissions = ['dashboard.login', 'mobile.login'] as const;
export type LoginAccess = (typeof LoginPermissions)[number];
export type UserPermissions = {
  userId: number;
  code: string;
  grants: PermissionGrant[];
};
export function grantKey(g: PermissionGrant) {
  return JSON.stringify([g.permission, g.scope, g.sessionId, g.unitId]);
}
export function validGrants(value: unknown): value is PermissionGrant[] {
  return (
    Array.isArray(value) &&
    value.length <= 100 &&
    Array.from(value).every(isPermissionGrant) &&
    new Set(value.map(grantKey)).size === value.length
  );
}

export type ActingUser = Delegation | { subject: string; grants?: never };
export function isActingUser(value: unknown): value is ActingUser {
  return (
    isDelegation(value) ||
    (!!value &&
      typeof value === 'object' &&
      Object.keys(value).length === 1 &&
      Object.prototype.hasOwnProperty.call(value, 'subject') &&
      validId((value as { subject: unknown }).subject, 50))
  );
}
export type GrantChange = 'replace' | 'grant' | 'revoke';
