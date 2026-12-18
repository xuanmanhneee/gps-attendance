import { AsyncLocalStorage } from 'node:async_hooks';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  SetMetadata,
} from '@nestjs/common';
import {
  PermissionErrorCode,
  isPermissionGrant,
  type Permission,
  type PermissionScope,
} from '@gps-attendance/shared';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import type { PermissionRepository } from './permission.repository';

const changes = {
  EXPLAIN: 'risk.explain',
  REFER: 'risk.refer',
  LOCK: 'risk.lock',
  UNLOCK: 'risk.unlock',
  CONFIRM: 'risk.confirm',
  DISMISS: 'risk.dismiss',
  CLEAR: 'risk.clear',
} as const satisfies Record<
  import('@gps-attendance/shared').RiskAction,
  Permission
>;
export function riskPermission(action: unknown) {
  if (typeof action !== 'string' || !Object.hasOwn(changes, action))
    throw new BadRequestException({
      code: PermissionErrorCode.INVALID_DELEGATION,
      message: 'Thao tác không hợp lệ',
    });
  return changes[action as keyof typeof changes];
}
export type Action =
  Permission | 'dashboard.login' | 'account.create' | 'account.read';
export type Policy =
  Action | 'public' | 'authenticated' | 'risk.change' | 'risk.list';
export const POLICY = Symbol('permission');
export const Require = (action: Policy, scope?: PermissionScope) =>
  SetMetadata(POLICY, { action, scope });

type Context = {
  locked?: { id: number; actions: SessionAction[] };
  actor: AuthenticatedUser;
  repository: PermissionRepository;
};
const context = new AsyncLocalStorage<Context>();
export function runAs<T>(
  actor: AuthenticatedUser,
  repository: PermissionRepository,
  work: () => T,
) {
  if (
    !Number.isSafeInteger(actor.sourceId) ||
    actor.sourceId !== repository.sourceId ||
    !Number.isSafeInteger(actor.userId) ||
    actor.userId < 1 ||
    !Array.isArray(actor.grants) ||
    !actor.grants.every(isPermissionGrant)
  )
    denied();
  return context.run({ actor, repository }, work);
}
export function denied(): never {
  throw new ForbiddenException({
    code: PermissionErrorCode.FORBIDDEN,
    message: 'Không có quyền thực hiện thao tác',
  });
}
export function hidden(): never {
  throw new NotFoundException({
    code: PermissionErrorCode.NOT_FOUND,
    message: 'Không tìm thấy tài nguyên',
  });
}
export function current() {
  return context.getStore() ?? denied();
}
export function has(
  actor: AuthenticatedUser,
  action: Action,
  scope?: PermissionScope,
) {
  if (
    action === 'dashboard.login' ||
    action === 'account.create' ||
    action === 'account.read'
  )
    return actor.sourceId === 1 && !!actor.permissions?.includes(action);
  return !!actor.grants?.some(
    (g) =>
      isPermissionGrant(g) &&
      g.permission === action &&
      (!scope || g.scope === scope),
  );
}
export function authorize(
  action: Action,
  id?: number,
  scope?: PermissionScope,
) {
  const { actor } = current();
  if ((id !== undefined && id !== actor.userId) || !has(actor, action, scope))
    denied();
  return actor;
}
export function authorizeAny(actions: Permission[], id?: number) {
  const { actor } = current();
  if (
    (id !== undefined && actor.userId !== id) ||
    !actions.some((action) => has(actor, action))
  )
    denied();
  return actor;
}
export async function authorizeRecords(id: number, actions: SessionAction[]) {
  const { actor, repository } = current();
  let granted = false;
  for (const action of actions) {
    if (!has(actor, action)) continue;
    granted = true;
    const scope = sessionScope(actor, action);
    if (scope.all || (await repository.visible(id, scope))) return;
  }
  if (!granted) denied();
  hidden();
}
export function rejectGrants(body: unknown) {
  const stack = [body];
  while (stack.length) {
    const value = stack.pop();
    if (!value || typeof value !== 'object') continue;
    for (const [key, item] of Object.entries(value)) {
      if (
        /^(groups?|groupIds?|riskLockable|access|rosterUnitIds|roles?|roleIds?|grants?|permissions?|allowedActions|sourceId|delegation|__proto__|constructor|prototype)$/i.test(
          key,
        )
      )
        throw new BadRequestException({
          code: PermissionErrorCode.INVALID_DELEGATION,
          message: 'Trường phân quyền không hợp lệ',
        });
      stack.push(item);
    }
  }
}

export async function unitScope(
  action:
    | 'unit.read'
    | 'user.list'
    | 'user.read'
    | 'roster.preview'
    | 'session.create',
) {
  const actor = authorize(action);
  if (
    has(actor, action, 'all') ||
    (action === 'session.create' && has(actor, action, 'own'))
  )
    return null;
  const targets = actor.grants!.flatMap((g) =>
    g.permission === action && g.scope === 'unit' ? [g.unitId] : [],
  );
  return targets.length ? current().repository.units(targets) : [];
}

type SessionAction =
  | 'session.cancel'
  | 'session.finalize'
  | 'roster.criteria'
  | 'record.correct'
  | 'session.read'
  | 'session.live'
  | 'session.update'
  | 'session.qr'
  | 'review.read'
  | 'review.decide'
  | 'device.trustFromReview'
  | 'session.list'
  | 'analytics.read'
  | 'record.read';
export function sessionScope(actor: AuthenticatedUser, action: SessionAction) {
  if (!has(actor, action)) denied();
  const grants = actor.grants!.filter((g) => g.permission === action);
  return {
    userId: actor.userId,
    all: has(actor, action, 'all'),
    own: has(actor, action, 'own'),
    assigned: grants.flatMap((g) =>
      g.scope === 'assigned' ? [g.sessionId] : [],
    ),
    units: grants.flatMap((g) => (g.scope === 'unit' ? [g.unitId] : [])),
  };
}
export type SessionScope = ReturnType<typeof sessionScope>;
export async function checkSession(
  action: SessionAction,
  session: { id: number; createdBy: number },
  id: number,
) {
  const scope = sessionScope(authorize(action, id), action);
  if (scope.all || (scope.own && session.createdBy === id)) return;
  if (
    !(scope.assigned.length || scope.units.length) ||
    !(await current().repository.visible(session.id, scope))
  )
    hidden();
}
export async function withAssignment<T>(
  session: { id: number; createdBy: number },
  actions: SessionAction[],
  work: () => Promise<T>,
) {
  const { actor, repository } = current();
  const scopes = actions
    .map((a) => sessionScope(actor, a))
    .filter((s) => !s.all && !(s.own && session.createdBy === actor.userId));
  const bound = () =>
    context.run(
      { actor, repository, locked: { id: session.id, actions } },
      work,
    );
  if (!scopes.length) return bound();
  if (scopes.some((s) => !s.assigned.length)) hidden();
  return repository.lockAssignment(
    session.id,
    actor.userId,
    scopes.map((s) => s.assigned),
    bound,
  );
}
export function requireReview(
  sessionId: number,
  userId: number,
  resolverId: number,
  trust = false,
) {
  authorize('review.decide', resolverId);
  const { locked } = current();
  if (
    resolverId === userId ||
    locked?.id !== sessionId ||
    !locked.actions.includes('review.decide') ||
    (trust && !locked.actions.includes('device.trustFromReview'))
  )
    denied();
}
export async function sessionActions(session: {
  id: number;
  createdBy: number;
}) {
  const { actor, repository } = current();
  const actions: SessionAction[] = [
    'session.read',
    'session.live',
    'session.qr',
    'session.update',
    'session.cancel',
    'session.finalize',
    'review.read',
    'review.decide',
    'device.trustFromReview',
    'record.correct',
    'roster.criteria',
    'record.read',
  ];
  const allowed: SessionAction[] = [];
  for (const action of actions) {
    if (!has(actor, action)) continue;
    const scope = sessionScope(actor, action);
    if (
      scope.all ||
      (scope.own && session.createdBy === actor.userId) ||
      ((scope.assigned.length || scope.units.length) &&
        (await repository.visible(session.id, scope)))
    )
      allowed.push(action);
  }
  return allowed;
}
// Chỉ các luồng dựng kết quả đã kiểm tra quyền mới được đọc dữ liệu trung gian.
type Projection = 'detail' | 'mine' | 'notice' | 'history' | 'roster';
const projection = new AsyncLocalStorage<Projection>();
export function sessionProjection(...kinds: Projection[]) {
  const kind = projection.getStore();
  return !!kind && kinds.includes(kind);
}
export function SessionProjection(kind: Projection): MethodDecorator {
  return (_target, _name, descriptor) => {
    const method = descriptor.value as (...args: unknown[]) => unknown;
    descriptor.value = function (this: unknown, ...args: unknown[]) {
      return projection.run(kind, () => method.apply(this, args));
    } as typeof descriptor.value;
  };
}
