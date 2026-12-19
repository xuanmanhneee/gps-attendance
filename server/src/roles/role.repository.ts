import type { PermissionGrant } from '@gps-attendance/shared';
export const ROLE_REPOSITORY = Symbol('ROLE_REPOSITORY');
export interface RoleInput {
  name: string;
  clients: string[];
  rules: PermissionGrant[];
}
export interface RoleRepository {
  catalog(): Promise<unknown>;
  save(id: string | undefined, input: RoleInput | null): Promise<unknown>;
  members(id: string, add: number[], remove: number[]): Promise<number[]>;
  assignment(
    sessionId: number,
    userId: number,
    assigned: boolean,
  ): Promise<boolean>;
}
