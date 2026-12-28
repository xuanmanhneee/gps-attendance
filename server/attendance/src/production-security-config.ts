const DEVELOPMENT_CORS_ORIGINS = [
  'http://localhost:8081',
  'http://127.0.0.1:8081',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

const REQUIRED_PRODUCTION_SECRETS = [
  'JWT_SECRET',
  'REFRESH_TOKEN_SECRET',
  'ATTENDANCE_QR_SECRET',
  'EMAIL_VERIFICATION_SECRET',
] as const;

type Environment = Record<string, string | undefined>;

export function getProductionSecurityConfig(env: Environment = process.env): {
  trustedProxyCidrs: string[];
  allowedCorsOrigins: string[];
} {
  const isProduction = env.NODE_ENV === 'production';
  const trustedProxyCidrs =
    env.TRUSTED_PROXY_CIDRS?.split(',')
      .map((cidr) => cidr.trim())
      .filter(Boolean) ?? [];
  const configuredOrigins =
    env.CORS_ORIGIN?.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean) ?? [];

  if (isProduction) {
    if (trustedProxyCidrs.length === 0) {
      throw new Error('TRUSTED_PROXY_CIDRS is required in production');
    }

    for (const key of REQUIRED_PRODUCTION_SECRETS) {
      const value = env[key];
      if (
        !value ||
        Buffer.byteLength(value, 'utf8') < 32 ||
        /^(replace-with|change-this)/i.test(value)
      ) {
        throw new Error(`${key} must be a non-placeholder secret of 32+ bytes`);
      }
    }

    if (env.JWT_SECRET === env.REFRESH_TOKEN_SECRET) {
      throw new Error(
        'JWT_SECRET and REFRESH_TOKEN_SECRET must be distinct in production',
      );
    }

    if (configuredOrigins.length === 0) {
      throw new Error(
        'CORS_ORIGIN must contain at least one production origin',
      );
    }
    for (const origin of configuredOrigins) {
      let parsedOrigin: URL;
      try {
        parsedOrigin = new URL(origin);
      } catch {
        throw new Error(`CORS_ORIGIN contains an invalid origin: ${origin}`);
      }
      if (
        parsedOrigin.protocol !== 'https:' ||
        parsedOrigin.origin !== origin ||
        origin === '*'
      ) {
        throw new Error(
          `CORS_ORIGIN must contain HTTPS origins only: ${origin}`,
        );
      }
    }

    if (
      env.LOAD_TEST_MODE === 'true' ||
      env.ENABLE_EXPO_GO_DEMO_ATTESTATION_BYPASS === 'true'
    ) {
      throw new Error('Test and demo bypasses are forbidden in production');
    }
  }

  const allowedCorsOrigins = isProduction
    ? configuredOrigins
    : [...new Set([...DEVELOPMENT_CORS_ORIGINS, ...configuredOrigins])];

  return { trustedProxyCidrs, allowedCorsOrigins };
}
