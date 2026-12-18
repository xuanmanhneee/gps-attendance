import type { PermissionGrant } from '@gps-attendance/shared';

export interface AuthenticatedUser {
  userId: number;
  username: string;
  sourceId?: number;
  subject?: string;

  grants?: PermissionGrant[];
  permissions?: string[];
}
