import type { Role } from '@gps-attendance/shared';
import { httpClient } from './http';

export type AccountStatus = 'active' | 'locked' | 'disabled';
export type ManagedRole = Exclude<Role, 'admin'>;

export interface ManagedAccount {
  id: number;
  userId: number;
  username: string;
  status: AccountStatus;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
  user: {
    id: number;
    code: string;
    fullname: string;
    role: Role;
    email: string | null;
    unitId: number | null;
    unitName: string | null;
    cohort: string | null;
    academicYear?: string | null;
    homeroomClass: string | null;
    studyMode?: string | null;
  };
}

export interface CreateManagedAccountRequest {
  code: string;
  fullname: string;
  role: ManagedRole;
  unitId: number;
  username: string;
  password: string;
}

export interface UpdateManagedAccountRequest {
  fullname?: string;
  email?: string | null;
  unitId?: number | null;
  cohort?: string | null;
  academicYear?: string | null;
  homeroomClass?: string | null;
  studyMode?: string | null;
  username?: string;
}

export interface ManagedAccountDetails {
  account: ManagedAccount;
  lastSessionAt: string | null;
  sessions: Array<{
    id: string;
    createdAt: string;
    expiresAt: string;
    revokedAt: string | null;
  }>;
  auditLogs: Array<{
    id: number;
    action: string;
    metadata: unknown;
    createdAt: string;
  }>;
  devices: Array<{
    id: number;
    deviceId: string;
    platform: string;
    model: string | null;
    trustStatus: string;
    isActive: boolean;
    lastSeenAt: string;
  }>;
}

export const accountsApi = {
  list() {
    return httpClient.get<ManagedAccount[]>('/v0/accounts');
  },

  create(request: CreateManagedAccountRequest) {
    return httpClient.post<{
      user: ManagedAccount['user'];
      account: Omit<ManagedAccount, 'user'>;
    }>('/v0/accounts', request);
  },

  updateStatus(id: number, status: AccountStatus, note?: string) {
    return httpClient.patch<Omit<ManagedAccount, 'user'>>(
      `/v0/accounts/${id}/status`,
      { status, ...(note !== undefined && { note }) },
    );
  },

  update(id: number, request: UpdateManagedAccountRequest) {
    return httpClient.patch<ManagedAccount>(`/v0/accounts/${id}`, request);
  },

  resetPassword(id: number) {
    return httpClient.post<{
      account: Omit<ManagedAccount, 'user'>;
      temporaryPassword: string;
    }>(`/v0/accounts/${id}/reset-password`, {});
  },

  getDetails(id: number) {
    return httpClient.get<ManagedAccountDetails>(`/v0/accounts/${id}/details`);
  },

  revokeSession(accountId: number, sessionId: string) {
    return httpClient.post<{ revoked: boolean }>(
      `/v0/accounts/${accountId}/sessions/${encodeURIComponent(sessionId)}/revoke`,
      {},
    );
  },
};
