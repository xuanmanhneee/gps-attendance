import type {
  AttendanceAnalyticsQuery,
  AttendanceSelect,
  AttendanceGroupBy,
  AttendanceAnalyticsResult,
  AttendanceSessionDetailResponse,
  CorrectAttendanceRequest,
  AttendanceSessionResponse,
  CreateAttendanceSessionRequest,
  UpdateAttendanceSessionRequest,
  UserFilterCriteria,
} from '@gps-attendance/shared';

import { httpClient } from './http';

/**
 * Chặn id không hợp lệ trước khi ghép URL (`/v2/attendance-sessions/NaN`).
 *
 * Page đã validate route param; đây là lớp phòng ngừa thứ hai ở tầng API.
 */
const assertSessionId = (id: number): number => {
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('Invalid attendance session id');
  }

  return id;
};

export const attendanceSessionsApi = {
  correct(id: number, userId: number, body: CorrectAttendanceRequest) {
    return httpClient.patch(
      `/v2/attendance-sessions/${assertSessionId(id)}/records/${userId}`,
      body,
    );
  },
  analytics<
    const S extends AttendanceSelect,
    const G extends AttendanceGroupBy = {},
  >(query: AttendanceAnalyticsQuery<S, G>) {
    return httpClient.postQuery<AttendanceAnalyticsResult<S, G>>(
      '/v2/attendance/analytics/query',
      query,
    );
  },
  qr(id: number) {
    return httpClient.getFresh<{ token: string; expiresAt: string }>(
      `/v2/attendance-sessions/${assertSessionId(id)}/qr`,
    );
  },
  close(id: number) {
    return httpClient.patch<AttendanceSessionResponse>(
      `/v2/attendance-sessions/${assertSessionId(id)}/close`,
    );
  },
  create(request: CreateAttendanceSessionRequest) {
    return httpClient.post<AttendanceSessionResponse>(
      '/v2/attendance-sessions',
      request,
    );
  },

  getAll(fresh = false) {
    return (fresh ? httpClient.getFresh : httpClient.get)<
      AttendanceSessionResponse[]
    >('/v2/attendance-sessions');
  },

  getCreatedByMe(fresh = false) {
    return (fresh ? httpClient.getFresh : httpClient.get)<
      AttendanceSessionResponse[]
    >('/v2/attendance-sessions/created-by-me');
  },

  getCreatedBy(userId: number, fresh = false) {
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new Error('Invalid organizer user id');
    }

    return (fresh ? httpClient.getFresh : httpClient.get)<
      AttendanceSessionResponse[]
    >(`/v2/attendance-sessions/created-by?userId=${userId}`);
  },

  getDetail(id: number, fresh = false) {
    return (
      fresh ? httpClient.getFresh : httpClient.get
    )<AttendanceSessionDetailResponse>(
      `/v2/attendance-sessions/${assertSessionId(id)}`,
    );
  },

  update(
    id: number,
    request: UpdateAttendanceSessionRequest,
    pendingOnly = false,
  ) {
    return httpClient.patch<AttendanceSessionResponse>(
      `/v2/attendance-sessions/${assertSessionId(id)}` +
        (pendingOnly ? '?pendingOnly=true' : ''),
      request,
    );
  },

  cancel(id: number, pendingOnly = false) {
    return httpClient.patch<AttendanceSessionResponse>(
      `/v2/attendance-sessions/${assertSessionId(id)}/cancel` +
        (pendingOnly ? '?pendingOnly=true' : ''),
    );
  },

  getCriteria(id: number) {
    return httpClient.get<{ criteria: UserFilterCriteria | null }>(
      `/v2/attendance-sessions/${assertSessionId(id)}/criteria`,
    );
  },
};
