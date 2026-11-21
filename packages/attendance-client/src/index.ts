import type {
  AttendanceStatus,
  CheckInChallengeRequest,
  CheckInChallengeResponse,
  CheckInRequest,
  CheckInResponse,
  Device,
  DeviceIntegrity,
  HttpClient,
  Location,
  MyAttendanceSessionResponse,
  SessionStatus,
} from '@gps-attendance/shared';

export type {
  AttendanceCheckInReason,
  AttendanceSessionResponse,
  AttendanceStatus,
  AttendanceValidationReason,
  AttendanceValidationStatus,
  CheckInChallengeResponse,
  CheckInRequest,
  CheckInResponse,
  Device,
  DeviceIntegrity,
  Location,
  MyAttendanceSessionResponse,
  SessionStatus,
} from '@gps-attendance/shared';

export type AttendanceIntegrityInput = Pick<
  CheckInRequest,
  'sessionId' | 'location' | 'device'
> & {
  /**
   * Challenge của server, null khi server không bật xác minh integrity. Bằng
   * chứng integrity phải được tạo kèm nonce này để không dùng lại được.
   */
  nonce: string | null;
};

export type AttendanceHttpClient = Pick<HttpClient, 'get' | 'post'>;

export interface AttendancePlatformAdapters {
  getLocation(): Promise<Location>;
  getDevice(): Promise<Device>;
  getIntegrity(input: AttendanceIntegrityInput): Promise<DeviceIntegrity>;
}

export interface AttendanceCheckInContext {
  location: Location;
  device: Device;
  integrity: DeviceIntegrity;
}

export interface AttendanceClient {
  collectCheckInContext(sessionId?: number): Promise<AttendanceCheckInContext>;
  buildCheckInPayload(sessionId: number): Promise<CheckInRequest>;
  getSessions(): Promise<MyAttendanceSessionResponse[]>;
  checkIn(sessionId: number): Promise<CheckInResponse>;
}

export type ParticipantSessionStatus =
  | Exclude<SessionStatus, 'open'>
  | AttendanceStatus;

export function getParticipantSessionStatus(
  session: MyAttendanceSessionResponse,
): ParticipantSessionStatus {
  return session.status === 'open'
    ? session.myAttendance.status
    : session.status;
}

export function canCheckIn(status: ParticipantSessionStatus): boolean {
  return status === 'absent';
}

export function createAttendanceClient(
  httpClient: AttendanceHttpClient,
  platform: AttendancePlatformAdapters,
): AttendanceClient {
  const collectCheckInContext = async (
    sessionId?: number,
  ): Promise<AttendanceCheckInContext> => {
    const [location, device] = await Promise.all([
      platform.getLocation(),
      platform.getDevice(),
    ]);
    if (sessionId === undefined) {
      return { location, device, integrity: { integrityToken: null } };
    }

    // Xin challenge sau khi lấy vị trí để nonce (hết hạn sau 120 giây) còn mới.
    const challenge = await httpClient.post<CheckInChallengeResponse>(
      '/v0/attendance/challenge',
      { sessionId } satisfies CheckInChallengeRequest,
    );
    const nonce = challenge?.nonce || null;
    const integrity = await platform.getIntegrity({
      sessionId,
      location,
      device,
      nonce,
    });
    return {
      location,
      device,
      integrity: nonce ? { ...integrity, nonce } : integrity,
    };
  };

  const buildCheckInPayload = async (
    sessionId: number,
  ): Promise<CheckInRequest> => ({
    sessionId,
    ...(await collectCheckInContext(sessionId)),
  });

  return {
    collectCheckInContext,
    buildCheckInPayload,
    getSessions: () =>
      httpClient.get<MyAttendanceSessionResponse[]>(
        '/v0/attendance-sessions/me',
      ),
    checkIn: async (sessionId: number) =>
      httpClient.post<CheckInResponse>(
        '/v0/attendance/check-in',
        await buildCheckInPayload(sessionId),
      ),
  };
}
