import type { AttendanceIdentity, PermissionProfile } from '../../api/permissions';

export type UserResponse = AttendanceIdentity;
export type UserProfileResponse = PermissionProfile;

export interface CreateUserRequest extends AttendanceIdentity {
  unitId: number;
}
