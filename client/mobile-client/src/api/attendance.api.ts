import { http } from './api';
import type {
  ApiResponse,
  CheckInRequestPayload,
  CheckInResponsePayload,
  DeviceAttestationChallengeRequest,
  DeviceAttestationChallengeResponse,
  AppAttestRegistrationRequest,
  AppAttestRegistrationResponse,
  AttendanceSessionResponse,
  MyAttendanceSessionResponse,
  StudentAttendanceHistoryItemDto,
  StudentAttendanceSummary,
  AttendanceHistoryEventDto,
  BleBeaconToken,
  DeviceBindingRequestPayload,
  DeviceBindingRequestResponse,
} from '@gps-attendance/shared';

export type AttendanceHistoryItem = StudentAttendanceHistoryItemDto;

export type CheckInRequest = CheckInRequestPayload;
export type ValidationResult = CheckInResponsePayload;
export type AttendanceSession = AttendanceSessionResponse;

export type MyDevice = {
  deviceId: string;
  platform: string;
  model: string | null;
  trustStatus: 'TRUSTED' | 'UNVERIFIED' | 'BLOCKED';
  firstSeenAt: string;
  lastSeenAt: string;
};

const SESSIONS_CACHE_TTL_MS = 30_000;

let cachedSessions:
  | {
      token: string;
      fetchedAt: number;
      response: ApiResponse<MyAttendanceSessionResponse[]>;
    }
  | undefined;
let sessionsCacheGeneration = 0;
let sessionsRequest:
  | {
      token: string;
      promise: Promise<ApiResponse<MyAttendanceSessionResponse[]>>;
    }
  | undefined;

function invalidateSessionsCache(): void {
  sessionsCacheGeneration += 1;
  cachedSessions = undefined;
}

export const AttendanceAPI = {
  getMyDevice(token: string): Promise<ApiResponse<MyDevice | null>> {
    return http.get<ApiResponse<MyDevice | null>>('/v0/devices/me', token);
  },

  getMyDeviceBindingRequest(
    token: string,
  ): Promise<ApiResponse<DeviceBindingRequestResponse | null>> {
    return http.get<ApiResponse<DeviceBindingRequestResponse | null>>(
      '/v0/devices/me/binding-request',
      token,
    );
  },

  submitDeviceBindingRequest(
    payload: DeviceBindingRequestPayload,
    token: string,
  ): Promise<ApiResponse<DeviceBindingRequestResponse>> {
    return http.post<ApiResponse<DeviceBindingRequestResponse>>(
      '/v0/devices/me/binding-request',
      payload,
      token,
    );
  },

  /**
   * Lấy các phiên mà user hiện tại được gán
   */
  getSessions(
    token: string,
    forceRefresh = false,
  ): Promise<ApiResponse<MyAttendanceSessionResponse[]>> {
    if (
      !forceRefresh &&
      cachedSessions?.token === token &&
      Date.now() - cachedSessions.fetchedAt < SESSIONS_CACHE_TTL_MS
    ) {
      return Promise.resolve(cachedSessions.response);
    }

    if (sessionsRequest?.token === token) {
      return sessionsRequest.promise;
    }

    const cacheGeneration = sessionsCacheGeneration;
    const promise = http.get<ApiResponse<MyAttendanceSessionResponse[]>>(
      '/v0/attendance-sessions/me',
      token,
    );
    const trackedPromise = promise
      .then((response) => {
        if (response.success && cacheGeneration === sessionsCacheGeneration) {
          cachedSessions = {
            token,
            fetchedAt: Date.now(),
            response,
          };
        }
        return response;
      })
      .finally(() => {
        if (sessionsRequest?.promise === trackedPromise) {
          sessionsRequest = undefined;
        }
      });

    sessionsRequest = { token, promise: trackedPromise };
    return trackedPromise;
  },

  /**
   * Lấy tổng quan chuyên cần của sinh viên hiện tại
   */
  async getMySummary(
    token: string,
  ): Promise<ApiResponse<StudentAttendanceSummary>> {
    return http.get<ApiResponse<StudentAttendanceSummary>>(
      '/v0/attendance/records/summary',
      token,
    );
  },

  /**
   * Lấy chi tiết một buổi học
   */
  async getSession(
    sessionId: number,
    token: string,
  ): Promise<ApiResponse<AttendanceSession>> {
    return http.get<ApiResponse<AttendanceSession>>(
      `/v0/attendance-sessions/${sessionId}/detail`,
      token,
    );
  },

  async getCreatedSessions(
    token: string,
  ): Promise<ApiResponse<AttendanceSession[]>> {
    // Admin nhận toàn bộ phiên đang mở; organizer nhận phiên do chính mình tạo.
    return http.get<ApiResponse<AttendanceSession[]>>(
      '/v0/attendance-sessions',
      token,
    );
  },

  async getBleBeaconToken(
    sessionId: number,
    token: string,
  ): Promise<ApiResponse<BleBeaconToken>> {
    return http.get<ApiResponse<BleBeaconToken>>(
      `/v0/attendance-sessions/${sessionId}/ble-beacon-token`,
      token,
    );
  },

  /**
   * Thực hiện điểm danh cho một buổi học
   * Gửi vị trí GPS, thông tin thiết bị và kiểm tra tính xác thực
   */
  async checkIn(
    payload: CheckInRequest,
    token: string,
  ): Promise<ApiResponse<ValidationResult>> {
    const response = await http.post<ApiResponse<ValidationResult>>(
      '/v0/attendance/check-in',
      payload,
      token,
    );
    if (response.success) invalidateSessionsCache();
    return response;
  },

  async requestAttestationChallenge(
    payload: DeviceAttestationChallengeRequest,
    token: string,
  ): Promise<ApiResponse<DeviceAttestationChallengeResponse>> {
    return http.post<ApiResponse<DeviceAttestationChallengeResponse>>(
      '/v0/attendance/attestation-challenge',
      payload,
      token,
    );
  },

  async registerAppleAppAttest(
    payload: AppAttestRegistrationRequest,
    token: string,
  ): Promise<ApiResponse<AppAttestRegistrationResponse>> {
    return http.post<ApiResponse<AppAttestRegistrationResponse>>(
      '/v0/attendance/app-attest/register',
      payload,
      token,
    );
  },

  /**
   * Lấy lịch sử điểm danh thực tế của user hiện tại từ DB
   */
  async getAttendanceHistory(
    token: string,
  ): Promise<ApiResponse<StudentAttendanceHistoryItemDto[]>> {
    return http.get<ApiResponse<StudentAttendanceHistoryItemDto[]>>(
      '/v0/attendance/records/mine',
      token,
    );
  },

  async getAttendanceHistoryEvents(
    token: string,
  ): Promise<ApiResponse<AttendanceHistoryEventDto[]>> {
    return http.get<ApiResponse<AttendanceHistoryEventDto[]>>(
      '/v0/attendance/records/events/mine',
      token,
    );
  },

  /**
   * Lấy chi tiết một bản ghi điểm danh
   */
  async getAttendanceRecord(
    recordId: number,
    token: string,
  ): Promise<ApiResponse<StudentAttendanceHistoryItemDto>> {
    return http.get<ApiResponse<StudentAttendanceHistoryItemDto>>(
      `/v0/attendance/records/${recordId}`,
      token,
    );
  },
};
