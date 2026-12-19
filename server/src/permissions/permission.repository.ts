import type { SessionScope } from './policy';
export const PERMISSION_REPOSITORY = Symbol('PERMISSION_REPOSITORY');
export interface PermissionRepository {
  readonly sourceId: number;
  checkUser(id: number, units?: number[] | null): Promise<void>;
  units(externalIds: string[]): Promise<number[]>;
  visible(id: number, scope: SessionScope): Promise<boolean>;
  lockAssignment<T>(
    sessionId: number,
    userId: number,
    targets: string[][],
    work: () => Promise<T>,
  ): Promise<T>;
}
