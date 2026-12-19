import type { PermissionGrant } from '@gps-attendance/shared';
export interface Actor {
  userId: number;
  grants?: PermissionGrant[];
}
