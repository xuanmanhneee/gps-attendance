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
  userId: number;
  nonce: string;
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
  integrity: DeviceIntegrity | null;
}

export interface AttendanceClient {
  collectCheckInContext(sessionId?: number): Promise<AttendanceCheckInContext>;
  buildCheckInPayload(sessionId: number): Promise<CheckInRequest>;
  getSessions(query?: {
    scope: 'current' | 'history' | 'calendar' | 'report';
    from?: string;
    until?: string;
    before?: number;
    limit?: number;
  }): Promise<MyAttendanceSessionResponse[]>;
  checkIn(sessionId: number, qrToken?: string): Promise<CheckInResponse>;
}

export type ParticipantSessionStatus =
  Exclude<SessionStatus, 'open'> | AttendanceStatus | 'review' | 'locked';

export function getParticipantSessionStatus(
  session: MyAttendanceSessionResponse,
): ParticipantSessionStatus {
  if (session.status === 'pending' || session.status === 'cancelled')
    return session.status;
  const { status, reviewState } = session.myAttendance;
  if (status !== 'absent') return status;
  if (reviewState === 'locked') return 'locked';
  if (reviewState === 'pending') return 'review';
  return session.status === 'open' ? 'absent' : 'closed';
}

export function canCheckIn(
  status: ParticipantSessionStatus,
  sessionStatus?: SessionStatus,
): boolean {
  return (
    status === 'absent' || (status === 'review' && sessionStatus === 'open')
  );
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
      return { location, device, integrity: null };
    }

    // Xin challenge sau khi lấy vị trí để nonce (hết hạn sau 120 giây) còn mới.
    const challenge = await httpClient.post<CheckInChallengeResponse>(
      '/v0/attendance/challenge',
      { sessionId } satisfies CheckInChallengeRequest,
    );
    const { nonce, userId } = challenge;
    if (!nonce || !Number.isSafeInteger(userId) || userId < 1)
      throw new Error('Invalid device challenge');
    const integrity = await platform.getIntegrity({
      sessionId,
      location,
      device,
      userId,
      nonce,
    });
    return {
      location,
      device,
      integrity: { ...integrity, nonce },
    };
  };

  const buildCheckInPayload = async (
    sessionId: number,
  ): Promise<CheckInRequest> => {
    const { location, device, integrity } =
      await collectCheckInContext(sessionId);
    if (!integrity?.publicKey || !integrity.signature)
      throw new Error('Missing device signature');
    return { sessionId, location, device, integrity };
  };

  return {
    collectCheckInContext,
    buildCheckInPayload,
    getSessions: (query) =>
      httpClient.get<MyAttendanceSessionResponse[]>(
        '/v0/attendance-sessions/me' +
          (query
            ? '?' +
              new URLSearchParams(
                Object.entries(query)
                  .filter(([, value]) => value !== undefined)
                  .map(([key, value]) => [key, String(value)]),
              ).toString()
            : ''),
      ),
    checkIn: async (sessionId: number, qrToken?: string) =>
      httpClient.post<CheckInResponse>('/v0/attendance/check-in', {
        ...(await buildCheckInPayload(sessionId)),
        ...(qrToken !== undefined && { qrToken }),
      }),
  };
}
