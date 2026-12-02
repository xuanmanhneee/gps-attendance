export const attendanceSessionCacheKey = (sessionId: number) =>
  `attendance:session:${sessionId}:context`;

export const lecturerVerificationCacheKey = (sessionId: number) =>
  `attendance:session:${sessionId}:lecturer-anchor`;

export const checkInDatabaseReadCountKey = 'attendance:check-in:database-reads';

export interface CachedLecturerVerification {
  latitude: number;
  longitude: number;
  accuracy: number;
  verifiedAt: Date;
}

export const NO_LECTURER_VERIFICATION = '-';

export function serializeLecturerVerification(
  verification: CachedLecturerVerification | null,
): string {
  if (!verification) return NO_LECTURER_VERIFICATION;
  return [
    verification.latitude,
    verification.longitude,
    verification.accuracy,
    verification.verifiedAt.toISOString(),
  ].join('|');
}

export function parseLecturerVerification(
  raw: string,
): CachedLecturerVerification | null {
  if (raw === NO_LECTURER_VERIFICATION) return null;

  if (raw.startsWith('{')) {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      (parsed as Record<string, unknown>).verifiedAt === null
    ) {
      return null;
    }
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      const value = parsed as Record<string, unknown>;
      const verifiedAt = new Date(String(value.verifiedAt ?? ''));
      if (
        typeof value.latitude === 'number' &&
        typeof value.longitude === 'number' &&
        typeof value.accuracy === 'number' &&
        value.accuracy >= 0 &&
        Number.isFinite(verifiedAt.getTime())
      ) {
        return {
          latitude: value.latitude,
          longitude: value.longitude,
          accuracy: value.accuracy,
          verifiedAt,
        };
      }
    }
    throw new Error('Cached lecturer verification is invalid');
  }

  const [latitudeRaw, longitudeRaw, accuracyRaw, verifiedAtRaw, ...extra] =
    raw.split('|');
  const latitude = Number(latitudeRaw);
  const longitude = Number(longitudeRaw);
  const accuracy = Number(accuracyRaw);
  const verifiedAt = new Date(verifiedAtRaw ?? '');
  if (
    extra.length > 0 ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(accuracy) ||
    accuracy < 0 ||
    !Number.isFinite(verifiedAt.getTime())
  ) {
    throw new Error('Cached lecturer verification is invalid');
  }

  return { latitude, longitude, accuracy, verifiedAt };
}
