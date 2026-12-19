import type { LoginAccess, PermissionGrant } from '@gps-attendance/shared';
export const ACCESS_REPOSITORY = Symbol('ACCESS_REPOSITORY');
export interface AccessInput {
  permissions: LoginAccess[];
  grants: PermissionGrant[];
}
export interface AccessRepository {
  catalog(): Promise<unknown>;
  replace(userId: number, input: AccessInput): Promise<unknown>;
  assignment(
    sessionId: number,
    userId: number,
    assigned: boolean,
  ): Promise<boolean>;
}
