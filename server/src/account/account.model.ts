import { type LoginAccess } from '@gps-attendance/shared';
export type AccountStatus = 'active' | 'locked' | 'disabled';

export interface Account {
  id: number;
  userId: number;
  username: string;
  passwordHash: string;
  status: AccountStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateAccountInput {
  login: LoginAccess;
  userId: number;
  username: string;
  passwordHash: string;
}

export interface CreateAccountWithUserInput {
  login: LoginAccess;
  code: string;
  fullname: string;
  unitId: number;
  username: string;
  password: string;
}
