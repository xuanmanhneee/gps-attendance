import type { PoolConfig } from 'pg';

export function parsePostgresPoolMax(
  raw: string | undefined,
  settingName = 'DB_POOL_MAX',
  fallback = 2,
): number {
  const value = Number(raw === undefined || raw.trim() === '' ? fallback : raw);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${settingName} must be a positive integer`);
  }
  return value;
}

export function createPostgresPoolConfig(
  connectionString: string,
  max: number,
  applicationName?: string,
): PoolConfig {
  return {
    connectionString,
    max,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    ...(applicationName ? { application_name: applicationName } : {}),
  };
}
