export const DEVICE_TRUST_CACHE_TTL_SECONDS = 2 * 60 * 60;

export const deviceTrustCacheKey = (userId: number, deviceId: string) =>
  `attendance:device-trust:${userId}:${deviceId}`;

export const deviceTrustWarmCacheKey = (userId: number) =>
  `attendance:device-trust:${userId}:warmed`;

export const deviceBindingCacheKey = (userId: number) =>
  `attendance:device-binding:${userId}`;
