export interface CachedAppAttestKey {
  keyId: string;
  publicKeyPem: string;
  counter: number;
}

export const appAttestCacheKey = (userId: number, deviceId: string) =>
  `attendance:app-attest:${userId}:${deviceId}`;
