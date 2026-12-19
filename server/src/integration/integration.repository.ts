import type {
  UserPermissions,
  PermissionGrant,
  GrantChange,
} from '@gps-attendance/shared';
import type {
  IntegrationUnitDto,
  IntegrationTagDto,
  IntegrationUserDto,
} from './dto/integration.dto';
export const INTEGRATION_REPOSITORY = Symbol('INTEGRATION_REPOSITORY');
export type SyncResult = {
  created: number;
  updated: number;
  unchanged: number;
  failed: { key: string; code: string; message: string }[];
};
export interface IntegrationRepository {
  permissions(
    code: string,
    change?: { mode: GrantChange; grants: PermissionGrant[] },
  ): Promise<UserPermissions>;
  syncUnits(items: IntegrationUnitDto[]): Promise<SyncResult>;
  syncUsers(items: IntegrationUserDto[]): Promise<SyncResult>;
  syncTags(items: IntegrationTagDto[]): Promise<SyncResult>;
  validateRoster(codes: string[]): Promise<void>;
  person(): Promise<{ code: string; fullname: string }>;
  lookup(
    externalId: string,
    action:
      'session.create' | 'session.read' | 'record.read' | 'session.cancel',
  ): Promise<{
    id: number;
    integrationDigest: string | null;
    flushedAt: Date | null;
    schedulePending: boolean;
    createdBy: number;
    status: string;
  } | null>;
  report(ids: string[]): Promise<
    {
      id: number;
      externalId: string;
      updatedAt: Date;
      openAt: Date;
      closeAt: Date;
      flushedAt: Date | null;
      size: number;
      cancelled: boolean;
    }[]
  >;
}
