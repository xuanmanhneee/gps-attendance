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

export interface CheckInMetrics {
  detailAt?: number;
  cameraAt?: number;
  actionAt?: number;
  sendAt?: number;
  resultAt?: number;
  qr?: boolean;
  gpsMs: number;
  challengeMs: number;
  signatureMs: number;
  integrityMs: number;
  apiMs: number;
  challenges: number;
  gpsReads: number;
  preparationErrors: number;
  reused: boolean;
  expiredGps: boolean;
  expiredChallenge: boolean;
  outcome: CheckInResponse['status'] | 'cancelled' | 'error';
}

export interface AttendancePlatformAdapters {
  getPublicKey?(): Promise<string>;
  report?(metrics: CheckInMetrics): void;
  now?(): number;
  prepareCheckIn?(): Promise<void>;
  sessionVersion?(): number;
  getLocation(): Promise<Location>;
  getDevice(): Promise<Device>;
  getIntegrity(
    input: AttendanceIntegrityInput,
    metrics: CheckInMetrics,
    publicKey?: string,
  ): Promise<DeviceIntegrity>;
}

export interface AttendanceCheckInContext {
  location: Location;
  device: Device;
  integrity: DeviceIntegrity | null;
}

export interface AttendanceClient {
  warmDevice(): void;
  openSession(sessionId: number, source: 'home' | 'detail' | 'camera'): void;
  prepareSession(
    sessionId: number,
  ): Promise<Location & { suggestQr?: boolean }>;
  cancelPreparation(): void;
  collectCheckInContext(sessionId?: number): Promise<AttendanceCheckInContext>;
  buildCheckInPayload(sessionId: number): Promise<CheckInRequest>;
  getSessions(query?: {
    scope: 'current' | 'history' | 'calendar' | 'report';
    from?: string;
    until?: string;
    before?: number;
    limit?: number;
  }): Promise<MyAttendanceSessionResponse[]>;
  checkIn(
    sessionId: number,
    qrToken?: string,
    requestReview?: boolean,
  ): Promise<CheckInResponse>;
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
  const now = platform.now ?? (() => performance.now());
  const fresh = (loc: Location) => {
    const age = Date.now() - loc.timestamp;
    return age >= 0 && age <= 10_000;
  };
  let warm: { version?: number; device: Promise<Device> } | undefined;
  function warmDevice() {
    const version = platform.sessionVersion?.();
    if (warm && warm.version === version) return;
    const device = platform.getDevice();
    warm = { version, device };
    void device.catch(() => {
      if (warm?.device === device) warm = undefined;
    });
  }
  function start(id?: number) {
    const version = platform.sessionVersion?.();
    const metrics: CheckInMetrics = {
      gpsMs: 0,
      challengeMs: 0,
      signatureMs: 0,
      integrityMs: 0,
      apiMs: 0,
      challenges: 0,
      gpsReads: 0,
      preparationErrors: 0,
      reused: false,
      expiredGps: false,
      expiredChallenge: false,
      outcome: 'cancelled',
    };
    let gps: Promise<Location> | undefined;
    let challenge: ReturnType<typeof requestChallenge> | undefined;
    let key: Promise<string> | undefined;
    function assertCurrent() {
      if (active !== state || version !== platform.sessionVersion?.())
        throw new Error('Attendance session changed');
    }
    async function readGps() {
      assertCurrent();
      const at = now();
      metrics.gpsReads++;
      try {
        return await platform.getLocation();
      } finally {
        metrics.gpsMs += now() - at;
      }
    }
    async function requestChallenge() {
      assertCurrent();
      if (id === undefined) throw new Error('Missing session');
      const at = now();
      metrics.challenges++;
      try {
        const data = await httpClient.post<CheckInChallengeResponse>(
          '/v2/attendance/challenge',
          {
            sessionId: id,
          } satisfies CheckInChallengeRequest,
        );
        if (
          !data.nonce ||
          !Number.isSafeInteger(data.userId) ||
          data.userId < 1 ||
          !Number.isFinite(data.expiresInSec) ||
          data.expiresInSec <= 0
        )
          throw new Error('Invalid device challenge');
        return { ...data, refreshAt: at + (data.expiresInSec - 10) * 1000 };
      } finally {
        metrics.challengeMs += now() - at;
      }
    }
    async function prepare() {
      assertCurrent();
      if (!gps) {
        gps = readGps();
        void gps.catch(() => {
          gps = undefined;
          metrics.preparationErrors++;
        });
      }
      if (!challenge) {
        challenge = requestChallenge();
        void challenge.catch(() => {
          challenge = undefined;
          metrics.preparationErrors++;
        });
      }
      if (!key && platform.getPublicKey) {
        key = platform.getPublicKey();
        void key.catch(() => {
          key = undefined;
          gps = undefined;
          challenge = undefined;
          metrics.preparationErrors++;
        });
      }
      const pending = gps;
      const [loc, policy] = await Promise.all([
        pending,
        challenge.catch(() => undefined),
        key?.catch(() => undefined),
      ]);
      assertCurrent();
      const preview = (sample: Location) => ({
        ...sample,
        suggestQr:
          !!policy?.maxAccuracyMeters &&
          !!policy.qrMaxAccuracyMeters &&
          !sample.isMockLocation &&
          sample.accuracy > policy.maxAccuracyMeters &&
          sample.accuracy <= policy.qrMaxAccuracyMeters,
      });
      if (fresh(loc) || metrics.actionAt !== undefined) return preview(loc);
      metrics.expiredGps = true;
      if (gps === pending) gps = readGps();
      try {
        const updated = await gps;
        assertCurrent();
        if (!updated || !fresh(updated)) throw new Error('Stale GPS');
        return preview(updated);
      } catch (error) {
        gps = undefined;
        throw error;
      }
    }
    async function collect(): Promise<AttendanceCheckInContext> {
      await platform.prepareCheckIn?.();
      assertCurrent();
      const prepared = gps;
      const [sample, device, initial, preparedKey, publicKey] =
        await Promise.all([
          prepared ? prepared.catch(readGps) : readGps(),
          warm && warm.version === version
            ? warm.device.catch(() => platform.getDevice())
            : platform.getDevice(),
          id === undefined
            ? null
            : challenge
              ? challenge.catch(requestChallenge)
              : requestChallenge(),
          key?.catch(() => null),
          id === undefined ? undefined : platform.getPublicKey?.(),
        ]);
      assertCurrent();
      if (preparedKey && preparedKey !== publicKey)
        throw new Error('Device key changed');
      if (id === undefined || !initial)
        return { location: sample, device, integrity: null };
      let location = sample;
      let current = initial;
      if (preparedKey === null) {
        [location, current] = await Promise.all([
          readGps(),
          requestChallenge(),
        ]);
      }
      let renewedGps = false;
      let renewedChallenge = false;
      for (;;) {
        assertCurrent();
        const stale = !fresh(location);
        const expiring = now() >= current.refreshAt;
        if (stale || expiring) {
          if ((stale && renewedGps) || (expiring && renewedChallenge))
            throw new Error('Expired check-in evidence');
          renewedGps ||= stale;
          renewedChallenge ||= expiring;
          metrics.expiredGps ||= stale;
          metrics.expiredChallenge ||= expiring;
          [location, current] = await Promise.all([
            stale ? readGps() : location,
            expiring ? requestChallenge() : current,
          ]);
          if (current.userId !== initial.userId)
            throw new Error('Attendance session changed');
          continue;
        }
        const { nonce, userId } = current;
        metrics.reused = !!prepared && !renewedGps && !!gps;
        const integrity = await platform.getIntegrity(
          { sessionId: id, location, device, userId, nonce },
          metrics,
          publicKey,
        );
        assertCurrent();
        if (publicKey && publicKey !== integrity.publicKey)
          throw new Error('Device key changed');
        if (now() >= current.refreshAt) continue;
        return { location, device, integrity: { ...integrity, nonce } };
      }
    }
    async function payload(sessionId: number): Promise<CheckInRequest> {
      const { location, device, integrity } = await collect();
      if (!integrity?.publicKey || !integrity.signature)
        throw new Error('Missing device signature');
      return { sessionId, location, device, integrity };
    }
    const state = {
      id,
      version,
      metrics,
      assertCurrent,
      prepare,
      collect,
      payload,
    };
    return state;
  }
  let active: ReturnType<typeof start> | undefined;
  function cancelPreparation() {
    const old = active;
    active = undefined;
    warm = undefined;
    if (old) platform.report?.({ ...old.metrics, resultAt: now() });
  }
  function select(id?: number) {
    if (
      active &&
      (active.id !== id || active.version !== platform.sessionVersion?.())
    )
      cancelPreparation();
    return (active ??= start(id));
  }
  const collectCheckInContext = async (id?: number) => {
    const state = begin(id);
    try {
      return await state.collect();
    } finally {
      if (state === active) active = undefined;
    }
  };

  function begin(id?: number) {
    const state = select(id);
    if (state.metrics.actionAt !== undefined)
      throw new Error('Check-in in progress');
    state.metrics.actionAt = now();
    return state;
  }

  const buildCheckInPayload = async (
    sessionId: number,
  ): Promise<CheckInRequest> => {
    const state = begin(sessionId);
    try {
      return await state.payload(sessionId);
    } finally {
      if (state === active) active = undefined;
    }
  };

  return {
    warmDevice,
    cancelPreparation,
    openSession(id, source) {
      const { metrics } = select(id);
      if (source === 'detail') metrics.detailAt ??= now();
      else if (source === 'camera') metrics.cameraAt ??= now();
    },
    async prepareSession(id) {
      if (!active || active.id !== id || active.metrics.actionAt !== undefined)
        throw new Error('Attendance session changed');
      return active.prepare();
    },
    collectCheckInContext,
    buildCheckInPayload,
    getSessions: (query) =>
      httpClient.get<MyAttendanceSessionResponse[]>(
        '/v2/attendance-sessions/me' +
          (query
            ? '?' +
              new URLSearchParams(
                Object.entries(query)
                  .filter(([, value]) => value !== undefined)
                  .map(([key, value]) => [key, String(value)]),
              ).toString()
            : ''),
      ),
    async checkIn(sessionId, qrToken, requestReview) {
      const state = begin(sessionId);
      const { metrics } = state;
      metrics.qr = qrToken !== undefined;
      try {
        const payload = await state.payload(sessionId);
        state.assertCurrent();
        metrics.sendAt = now();
        const result = await httpClient.post<CheckInResponse>(
          '/v2/attendance/check-in',
          {
            ...payload,
            ...(requestReview && { requestReview }),
            ...(qrToken !== undefined && { qrToken }),
          },
        );
        state.assertCurrent();
        metrics.outcome = result.status;
        return result;
      } catch (error) {
        metrics.outcome = 'error';
        throw error;
      } finally {
        if (active === state) {
          active = undefined;
          metrics.resultAt = now();
          if (metrics.sendAt !== undefined)
            metrics.apiMs = metrics.resultAt - metrics.sendAt;
          platform.report?.(metrics);
        }
      }
    },
  };
}
