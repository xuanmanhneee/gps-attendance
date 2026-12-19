import { AsyncLocalStorage } from 'node:async_hooks';
import { SetMetadata } from '@nestjs/common';
import { POLICY, denied, rejectGrants } from '../permissions/policy';
import type { AuthenticatedUser } from './types/authenticated-user.type';

export type LocalAction =
  | 'dashboard.login'
  | 'account.read'
  | 'account.create'
  | 'role.read'
  | 'role.manage'
  | 'role.assign';
export const Local = (action: LocalAction) =>
  SetMetadata(POLICY, { action, local: true });
export const localAccess = new AsyncLocalStorage<AuthenticatedUser>();
export function authorizeLocal(action: LocalAction) {
  const user = localAccess.getStore();
  if (!user?.permissions?.includes(action)) denied();
  return user;
}
export function checkLocalRequest(
  user: AuthenticatedUser,
  action: LocalAction,
  body: unknown,
) {
  if (!user.permissions?.includes(action)) denied();
  // RolesController kiểm tra chính xác từng trường và scope của bộ quy tắc.
  if (action === 'role.manage') return;
  if (action === 'account.create' && body && typeof body === 'object') {
    const { groupId, ...rest } = body as Record<string, unknown>;
    rejectGrants(rest);
  } else rejectGrants(body);
}
