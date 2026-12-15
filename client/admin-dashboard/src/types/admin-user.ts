import type { Role } from '@gps-attendance/shared';

export type AdminUser = {
  id: number;
  code: string;
  fullname: string;
  role: Role;
  unitId: number;
};

export type CreateAccountWithUserRequest = {
  code: string;
  fullname: string;
  role: Exclude<Role, 'admin'>;
  unitId: number;
  username: string;
  password: string;
};
