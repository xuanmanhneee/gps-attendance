import type {
  AttendanceSessionDetailResponse,
  AttendanceSessionLiveSnapshot,
  AttendanceSessionResponse,
  CreateAttendanceSessionRequest,
  LecturerAttendanceAnalytics,
  AttendanceReviewDecision,
  AttendanceReviewReason,
  AttendanceAbsenceStatisticsResponse,
  AttendanceStatus,
  UpdateAttendanceSessionRequest,
} from '@gps-attendance/shared';

import { httpClient } from './http';

export interface RegistryRoomOption {
  id: number;
  code: string;
  name: string;
  floor: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  building: {
    id: number;
    code: string;
    name: string;
    type: 'BUILDING' | 'FACILITY';
    status: 'ACTIVE' | 'INACTIVE';
    verified: boolean;
    latitude: number;
    longitude: number;
    geofenceRadius: number | null;
    gpsAccuracyThreshold: number | null;
  } | null;
}

export interface TeachingSectionOption {
  id: number;
  code: string;
  course: { code: string; name: string };
  term: {
    name: string;
    academicYear: string;
    semester: number;
    startDate: string;
    endDate: string;
  };
  room: RegistryRoomOption | null;
  activeEnrollmentCount: number;
  taughtSessionCount: number;
  allowOrganizerDeviceTrust: boolean;
  lecturerName?: string | null;
  lecturerCode?: string | null;
  lecturers?: Array<{ id: number; code: string; fullname: string }>;
  timetable: Array<{
    id: number;
    dayOfWeek: number;
    scheduledDate: string | null;
    startMinute: number;
    endMinute: number;
    room: RegistryRoomOption | null;
  }>;
}

export interface SectionRosterStudent {
  id: number;
  code: string;
  fullname: string;
  email: string | null;
  enrolledAt: string;
}

export interface SectionRoster {
  section: {
    id: number;
    code: string;
    capacity: number | null;
    lecturerId: number | null;
    course: { code: string; name: string };
    term: { name: string; academicYear: string; semester: number };
  };
  students: SectionRosterStudent[];
}

export interface LecturerGpsEvidence {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: string;
}

export interface DynamicQrToken {
  token: string;
  expiresAt: string;
}

export const attendanceSessionsApi = {
  create(request: CreateAttendanceSessionRequest) {
    return httpClient.post<AttendanceSessionResponse>(
      '/v0/attendance-sessions',
      request,
    );
  },

  getTeachingSections() {
    return httpClient.get<TeachingSectionOption[]>(
      '/v0/attendance-sessions/teaching-sections',
    );
  },

  getParticipantCohorts() {
    return httpClient.getFresh<string[]>(
      '/v0/attendance-sessions/student-cohorts',
    );
  },

  getSectionRoster(sectionId: number) {
    return httpClient.get<SectionRoster>(
      `/v0/attendance-sessions/sections/${sectionId}/roster`,
    );
  },

  verifyLecturerLocation(sessionId: number, evidence: LecturerGpsEvidence) {
    return httpClient.post<{
      status: 'PASS' | 'WARNING';
      reasons: string[];
      distanceMeters: number;
      sessionCenterChanged: false;
    }>(
      `/v0/attendance-sessions/${sessionId}/lecturer-location-verification`,
      evidence,
    );
  },

  updateDeviceTrust(
    registeredDeviceId: number,
    trustStatus: 'UNVERIFIED' | 'TRUSTED' | 'BLOCKED',
    note?: string,
    sessionId?: number,
  ) {
    return httpClient.patch<{
      id: number;
      userCode: string;
      deviceId: string;
      trustStatus: 'UNVERIFIED' | 'TRUSTED' | 'BLOCKED';
      trustedExceptionSessionId?: number | null;
      trustedExceptionExpiresAt?: string | null;
    }>(`/v0/admin/devices/${registeredDeviceId}/trust`, {
      trustStatus,
      note,
      sessionId,
    });
  },

  getAll() {
    return httpClient.get<AttendanceSessionResponse[]>(
      '/v0/attendance-sessions',
    );
  },

  getCreatedByMe() {
    return httpClient.get<AttendanceSessionResponse[]>(
      '/v0/attendance-sessions/created-by-me',
    );
  },

  getAnalytics() {
    return httpClient.get<LecturerAttendanceAnalytics>(
      '/v0/attendance-sessions/analytics',
    );
  },

  getAbsenceStatistics(filters?: { from?: string; to?: string }) {
    const params = new URLSearchParams();
    if (filters?.from) params.set('from', filters.from);
    if (filters?.to) params.set('to', filters.to);
    const query = params.toString();
    return httpClient.get<AttendanceAbsenceStatisticsResponse>(
      `/v0/attendance-sessions/absence-statistics${query ? `?${query}` : ''}`,
    );
  },

  reviewAttempt(
    sessionId: number,
    attemptId: number,
    decision: AttendanceReviewDecision,
    note: string,
    reviewReason?: AttendanceReviewReason,
  ) {
    return httpClient.post<null>(
      `/v0/attendance-sessions/${sessionId}/attempts/${attemptId}/review`,
      { decision, note, reviewReason },
    );
  },
  overrideRecordStatus(
    sessionId: number,
    userId: number,
    status: AttendanceStatus,
    reason: string,
  ) {
    return httpClient.patch<null>(
      `/v0/attendance-sessions/${sessionId}/records/${userId}/status`,
      { status, reason },
    );
  },

  getDetail(id: number, fresh = false) {
    const path = `/v0/attendance-sessions/${id}/detail`;
    return fresh
      ? httpClient.getFresh<AttendanceSessionDetailResponse>(path)
      : httpClient.get<AttendanceSessionDetailResponse>(path);
  },
  getDynamicQr(id: number) {
    return httpClient.get<DynamicQrToken>(
      `/v0/attendance-sessions/${id}/dynamic-qr`,
    );
  },
  update(id: number, request: UpdateAttendanceSessionRequest) {
    return httpClient.patch<AttendanceSessionResponse>(
      `/v0/attendance-sessions/${id}`,
      request,
    );
  },
  getLiveSnapshot(id: number, etag?: string | null) {
    return httpClient.getConditional<AttendanceSessionLiveSnapshot>(
      `/v0/attendance-sessions/${id}/live-attendance`,
      etag,
    );
  },
  close(id: number) {
    return httpClient.post<AttendanceSessionResponse>(
      `/v0/attendance-sessions/${id}/close`,
    );
  },

  cancel(id: number) {
    return httpClient.patch<AttendanceSessionResponse>(
      `/v0/attendance-sessions/${id}/cancel`,
    );
  },

  remove(id: number) {
    return httpClient.delete<null>(`/v0/attendance-sessions/${id}`);
  },
};
