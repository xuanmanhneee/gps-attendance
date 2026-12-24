import { Role } from '@gps-attendance/shared';

export type AccountStatus = 'active' | 'locked' | 'disabled';

export interface Account {
  id: number;
  userId: number;
  username: string;
  passwordHash: string | null;
  googleId: string | null;
  status: AccountStatus;
  mustChangePassword: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AccountWithUser {
  account: Account;
  user: {
    id: number;
    code: string;
    fullname: string;
    role: Role;
    email?: string | null;
    unitId: number | null;
    unitName: string | null;
    cohort: string | null;
    academicYear?: string | null;
    homeroomClass: string | null;
    studyMode?: string | null;
  };
}

export interface ManagedAccountUpdate {
  username?: string;
  fullname?: string;
  email?: string | null;
  unitId?: number | null;
  cohort?: string | null;
  academicYear?: string | null;
  homeroomClass?: string | null;
  studyMode?: string | null;
}

export interface ManagedAccountDetail {
  account: AccountWithUser;
  lastSessionAt: Date | null;
  sessions: Array<{
    id: string;
    createdAt: Date;
    expiresAt: Date;
    revokedAt: Date | null;
  }>;
  auditLogs: Array<{
    id: number;
    action: string;
    metadata: unknown;
    createdAt: Date;
  }>;
  devices: Array<{
    id: number;
    deviceId: string;
    platform: string;
    model: string | null;
    trustStatus: string;
    isActive: boolean;
    lastSeenAt: Date;
  }>;
}

export interface CreateAccountInput {
  userId: number;
  username: string;
  passwordHash: string;
  mustChangePassword?: boolean;
}

export interface CreateAccountWithUserInput {
  code: string;
  fullname: string;
  role: Role;
  unitId: number;
  username: string;
  password: string;
  mustChangePassword?: boolean;
}
