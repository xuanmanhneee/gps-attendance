import type {
  AttendanceAnalyticsQuery,
  AttendanceSelect,
  AttendanceGroupBy,
  AttendanceAnalyticsResult,
  AttendanceSessionDetailResponse,
  CorrectAttendanceRequest,
  attendanceSummary,
  AttendanceSessionResponse,
  CreateAttendanceSessionRequest,
  UpdateAttendanceSessionRequest,
  UserFilterCriteria,
} from '@gps-attendance/shared';

import { httpClient } from './http';

/**
 * Chặn id không hợp lệ trước khi ghép URL (`/v0/attendance-sessions/NaN`).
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
      `/v0/attendance-sessions/${assertSessionId(id)}/records/${userId}`,
      body,
    );
  },
  analytics<
    const S extends AttendanceSelect,
    const G extends AttendanceGroupBy = {},
  >(query: AttendanceAnalyticsQuery<S, G>) {
    return httpClient.postQuery<AttendanceAnalyticsResult<S, G>>(
      '/v0/attendance/analytics/query',
      query,
    );
  },
  statistics(query: URLSearchParams) {
    return httpClient.getFresh<
      ReturnType<typeof attendanceSummary> & {
        provisional: boolean;
        absences: import('@gps-attendance/shared').AbsenceReport[];
      }
    >(`/v0/attendance-sessions/statistics?${query}`);
  },
  qr(id: number) {
    return httpClient.getFresh<{ token: string; expiresAt: string }>(
      `/v0/attendance-sessions/${assertSessionId(id)}/qr`,
    );
  },
  close(id: number) {
    return httpClient.patch<AttendanceSessionResponse>(
      `/v0/attendance-sessions/${assertSessionId(id)}/close`,
    );
  },
  create(request: CreateAttendanceSessionRequest) {
    return httpClient.post<AttendanceSessionResponse>(
      '/v0/attendance-sessions',
      request,
    );
  },

  getAll(fresh = false) {
    return (fresh ? httpClient.getFresh : httpClient.get)<
      AttendanceSessionResponse[]
    >('/v0/attendance-sessions');
  },

  /** Chỉ dùng cho page organizer: endpoint backend yêu cầu role organizer. */
  getCreatedByMe(fresh = false) {
    return (fresh ? httpClient.getFresh : httpClient.get)<
      AttendanceSessionResponse[]
    >('/v0/attendance-sessions/created-by-me');
  },

  /**
   * Lọc session theo organizer cho admin.
   *
   * Chỉ dùng khi UI admin cần lọc theo organizer vì endpoint backend yêu cầu
   * role admin (`GET /created-by?userId=...`).
   */
  getCreatedBy(userId: number, fresh = false) {
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new Error('Invalid organizer user id');
    }

    return (fresh ? httpClient.getFresh : httpClient.get)<
      AttendanceSessionResponse[]
    >(`/v0/attendance-sessions/created-by?userId=${userId}`);
  },

  getDetail(id: number, fresh = false) {
    return (
      fresh ? httpClient.getFresh : httpClient.get
    )<AttendanceSessionDetailResponse>(
      `/v0/attendance-sessions/${assertSessionId(id)}`,
    );
  },

  update(
    id: number,
    request: UpdateAttendanceSessionRequest,
    pendingOnly = false,
  ) {
    return httpClient.patch<AttendanceSessionResponse>(
      `/v0/attendance-sessions/${assertSessionId(id)}` +
        (pendingOnly ? '?pendingOnly=true' : ''),
      request,
    );
  },

  cancel(id: number, pendingOnly = false) {
    return httpClient.patch<AttendanceSessionResponse>(
      `/v0/attendance-sessions/${assertSessionId(id)}/cancel` +
        (pendingOnly ? '?pendingOnly=true' : ''),
    );
  },

  getCriteria(id: number) {
    return httpClient.get<{ criteria: UserFilterCriteria | null }>(
      `/v0/attendance-sessions/${assertSessionId(id)}/criteria`,
    );
  },
};
