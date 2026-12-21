import { Role } from '../auth';

export interface UserResponse {
  code: string;
  role: Role;
  fullname: string;
}

export interface UserProfileResponse {
  code: string;
  role: Role;
  fullname: string;
  mustChangePassword?: boolean;
  email?: string | null;
  emailVerified: boolean;
  phone?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  address?: string | null;
  programName?: string | null;
  cohort?: string | null;
  studyMode?: string | null;
  workStartDate?: string | null;
}

export interface UpdateMyProfileRequest {
  fullname: string;
  phone: string | null;
  dateOfBirth: string | null;
  gender: string | null;
  address: string | null;
  programName: string | null;
  cohort: string | null;
  studyMode: string | null;
  workStartDate: string | null;
}

export interface RequestMyEmailChangeRequest {
  email: string;
}

export interface ConfirmMyEmailChangeRequest {
  code: string;
}

export interface MyEmailChangeStatusResponse {
  pendingEmail: string | null;
}

export type UserProfileDto = UserProfileResponse;

export interface CreateUserRequest {
  code: string;
  role: Role;
  fullname: string;
  unitId: number;
}
