import { httpClient } from './http';
import type { AdminDeviceBindingRequestResponse } from '@gps-attendance/shared';

export interface RegisteredDeviceItem {
  id: number;
  userId: number;
  userCode: string;
  userFullname: string;
  userEmail: string;
  className: string | null;
  deviceId: string;
  isActive: boolean;
  platform: string;
  model: string | null;
  trustStatus: 'UNVERIFIED' | 'TRUSTED' | 'BLOCKED';
  trustedExceptionSessionId: number | null;
  trustedExceptionExpiresAt: string | null;
  trustedExceptionReason: string | null;
  trustedExceptionUsedAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  blockedAt: string | null;
  wasUsedByAnotherAccount: boolean;
  historyStatus: 'RESET' | 'BLOCKED' | 'UNVERIFIED' | null;
}

export interface ListDevicesResponse {
  items: RegisteredDeviceItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  stats: {
    activeTotal: number;
    trusted: number;
    unverified: number;
    blocked: number;
    historyTotal: number;
  };
  classes: string[];
}

export interface ReplaceDevicePayload {
  newDeviceId?: string;
  newModel?: string;
  newPlatform?: string;
  trustStatus?: 'UNVERIFIED' | 'TRUSTED' | 'BLOCKED';
  note?: string;
}

export interface SectionDeviceStudent {
  userId: number;
  userCode: string;
  userFullname: string;
  userEmail: string | null;
  organizerDeviceChanges: { used: number; limit: number };
  devices: Array<{
    id: number;
    deviceId: string;
    platform: string;
    model: string | null;
    isActive: boolean;
    trustStatus: 'UNVERIFIED' | 'TRUSTED' | 'BLOCKED';
    isDuplicateDeviceId: boolean;
    trustedPermanentlyAt: string | null;
    trustedExceptionSessionId: number | null;
    trustedExceptionExpiresAt: string | null;
    trustedExceptionReason: string | null;
    trustedExceptionUsedAt: string | null;
    firstSeenAt: string;
    lastSeenAt: string;
    blockedAt: string | null;
  }>;
  latestBindingRequest: {
    id: number;
    deviceId: string;
    platform: string;
    model: string | null;
    reason: string;
    status: string;
    isDuplicateDeviceId: boolean;
    requestedAt: string;
    reviewedAt: string | null;
    reviewerNote: string | null;
  } | null;
}

export interface SectionDevicesResponse {
  section: {
    id: number;
    code: string;
    term: { name: string; academicYear: string; semester: number };
    allowOrganizerDeviceTrust: boolean;
  };
  students: SectionDeviceStudent[];
}

export interface BatchDeviceBindingReviewResult {
  results: Array<{
    requestId: number;
    success: boolean;
    status?: 'APPROVED' | 'REJECTED';
    message?: string;
  }>;
  succeededCount: number;
  failedCount: number;
}

export interface DeviceTrustDelegationRequestItem {
  id: number;
  section: {
    id: number;
    code: string;
    course: { code: string; name: string };
    term: { name: string; academicYear: string; semester: number };
  };
  requester: { id: number; code: string; fullname: string };
  requestNote: string | null;
  createdAt: string;
}

export const deviceTrustApi = {
  getPendingSectionBindingRequestCount() {
    return httpClient.get<{ pendingCount: number }>(
      '/v0/attendance-sessions/device-binding-requests/pending-count',
    );
  },

  listSectionDevices(sectionId: number) {
    return httpClient.get<SectionDevicesResponse>(
      `/v0/attendance-sessions/sections/${sectionId}/devices`,
    );
  },

  getSectionDelegationRequest(sectionId: number) {
    return httpClient.get<{
      id: number;
      status: 'PENDING' | 'APPROVED' | 'REJECTED';
      requestNote: string | null;
      reviewerNote: string | null;
      createdAt: string;
      reviewedAt: string | null;
    } | null>(
      `/v0/attendance-sessions/sections/${sectionId}/device-trust-delegation-request`,
    );
  },

  submitSectionDelegationRequest(sectionId: number, note?: string) {
    return httpClient.post<{
      id: number;
      status: 'PENDING' | 'APPROVED' | 'REJECTED';
      requestNote: string | null;
      reviewerNote: string | null;
      createdAt: string;
      reviewedAt: string | null;
    }>(
      `/v0/attendance-sessions/sections/${sectionId}/device-trust-delegation-request`,
      { note },
    );
  },

  listDelegationRequests() {
    return httpClient.get<DeviceTrustDelegationRequestItem[]>(
      '/v0/admin/device-trust-delegation-requests',
    );
  },

  reviewDelegationRequest(
    requestId: number,
    action: 'approve' | 'reject',
    note?: string,
  ) {
    return httpClient.post<{
      id: number;
      sectionId: number;
      status: 'APPROVED' | 'REJECTED';
      allowOrganizerDeviceTrust: boolean;
      reviewedAt: string;
    }>(`/v0/admin/device-trust-delegation-requests/${requestId}/review`, {
      action,
      note,
    });
  },

  approveSectionBindingRequest(
    sectionId: number,
    requestId: number,
    note?: string,
  ) {
    return httpClient.post(
      `/v0/attendance-sessions/sections/${sectionId}/device-binding-requests/${requestId}/approve`,
      { note },
    );
  },

  rejectSectionBindingRequest(
    sectionId: number,
    requestId: number,
    note?: string,
  ) {
    return httpClient.post(
      `/v0/attendance-sessions/sections/${sectionId}/device-binding-requests/${requestId}/reject`,
      { note },
    );
  },

  batchReviewSectionBindingRequests(
    sectionId: number,
    requestIds: number[],
    action: 'approve' | 'reject',
    note?: string,
  ) {
    return httpClient.post<BatchDeviceBindingReviewResult>(
      `/v0/attendance-sessions/sections/${sectionId}/device-binding-requests/batch-review`,
      { requestIds, action, note },
    );
  },

  updateSectionDeviceTrust(
    sectionId: number,
    deviceId: number,
    trustStatus: 'UNVERIFIED' | 'TRUSTED' | 'BLOCKED',
    note?: string,
    sessionId?: number,
  ) {
    return httpClient.patch(
      `/v0/attendance-sessions/sections/${sectionId}/devices/${deviceId}/trust`,
      { trustStatus, note, sessionId },
    );
  },

  replaceSectionDevice(
    sectionId: number,
    deviceId: number,
    data: ReplaceDevicePayload,
  ) {
    return httpClient.post(
      `/v0/attendance-sessions/sections/${sectionId}/devices/${deviceId}/replace`,
      data,
    );
  },

  resetSectionDevice(sectionId: number, deviceId: number, note?: string) {
    const query = note ? `?note=${encodeURIComponent(note)}` : '';
    return httpClient.delete(
      `/v0/attendance-sessions/sections/${sectionId}/devices/${deviceId}${query}`,
    );
  },

  listBindingRequests() {
    return httpClient.get<AdminDeviceBindingRequestResponse[]>(
      '/v0/admin/device-binding-requests',
    );
  },

  approveBindingRequest(id: number) {
    return httpClient.post<{
      id: number;
      deviceId: string;
      status: string;
    }>(`/v0/admin/device-binding-requests/${id}/approve`);
  },

  rejectBindingRequest(id: number, note?: string) {
    return httpClient.post<{
      id: number;
      deviceId: string;
      status: string;
    }>(`/v0/admin/device-binding-requests/${id}/reject`, { note });
  },

  list(params?: {
    search?: string;
    trustStatus?: string;
    page?: number;
    limit?: number;
    className?: string;
    scope?: 'active' | 'history';
    includeHistory?: boolean;
  }) {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.trustStatus && params.trustStatus !== 'ALL') {
      query.set('trustStatus', params.trustStatus);
    }
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.className) query.set('className', params.className);
    if (params?.scope) query.set('scope', params.scope);
    if (params?.includeHistory) query.set('includeHistory', 'true');

    const qs = query.toString();
    return httpClient.get<ListDevicesResponse>(
      `/v0/admin/devices${qs ? `?${qs}` : ''}`,
    );
  },
  listClasses() {
    return httpClient.get<string[]>('/v0/admin/devices/classes');
  },

  updateTrust(
    id: number,
    trustStatus: 'UNVERIFIED' | 'BLOCKED',
    note?: string,
  ) {
    return httpClient.patch<{
      id: number;
      userCode: string;
      userFullname: string;
      deviceId: string;
      platform: string;
      model: string | null;
      trustStatus: string;
      blockedAt: string | null;
    }>(`/v0/admin/devices/${id}/trust`, { trustStatus, note });
  },

  approvePermanently(id: number) {
    return httpClient.post<{
      id: number;
      userCode: string;
      userFullname: string;
      deviceId: string;
      trustStatus: 'TRUSTED';
      trustedPermanentlyAt: string;
    }>(`/v0/admin/devices/${id}/approve`);
  },

  replaceDevice(id: number, data: ReplaceDevicePayload) {
    return httpClient.post<{
      id: number;
      userCode: string;
      userFullname: string;
      deviceId: string;
      platform: string;
      model: string | null;
      trustStatus: string;
      blockedAt: string | null;
    }>(`/v0/admin/devices/${id}/replace`, data);
  },

  resetDevice(id: number, note?: string) {
    const query = note ? `?note=${encodeURIComponent(note)}` : '';
    return httpClient.delete<{
      message: string;
      userCode: string;
      userFullname: string;
    }>(`/v0/admin/devices/${id}${query}`);
  },
};
