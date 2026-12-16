export type GeofenceStatus = 'unknown' | 'inside' | 'outside';

export interface GeofenceAssessment {
  status: GeofenceStatus;
  nearBoundary: boolean;
}

const EARTH_RADIUS_METERS = 6_371_000;

/** Tính khoảng cách Haversine (mét) giữa hai tọa độ GPS. */
export function haversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(
    2 * EARTH_RADIUS_METERS * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)),
  );
}

export function assessGeofence(
  distanceMeters: number | null,
  radiusMeters: number,
  accuracyMeters: number | null,
): GeofenceAssessment {
  if (distanceMeters === null) {
    return { status: 'unknown', nearBoundary: false };
  }

  return {
    status: distanceMeters <= radiusMeters ? 'inside' : 'outside',
    nearBoundary:
      accuracyMeters !== null &&
      accuracyMeters >= 0 &&
      Math.abs(distanceMeters - radiusMeters) <= accuracyMeters,
  };
}
