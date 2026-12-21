import type { Role } from '@gps-attendance/shared';

export interface User {
  id: number;
  code: string;
  role: Role;
  unitId: number | null;
  fullname: string;
  email?: string | null;
  emailVerified?: boolean;
  phone?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  address?: string | null;
  programName?: string | null;
  cohort?: string | null;
  homeroomClass?: string | null;
  studyMode?: string | null;
  workStartDate?: string | null;

  createdAt: Date;
  updatedAt: Date;
}

export type UserProfileUpdate = Partial<
  Pick<
    User,
    | 'fullname'
    | 'email'
    | 'emailVerified'
    | 'phone'
    | 'dateOfBirth'
    | 'gender'
    | 'address'
    | 'programName'
    | 'cohort'
    | 'studyMode'
    | 'workStartDate'
  >
>;
