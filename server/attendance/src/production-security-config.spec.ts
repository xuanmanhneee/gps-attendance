import { getProductionSecurityConfig } from './production-security-config';

describe('getProductionSecurityConfig', () => {
  const productionEnv = {
    NODE_ENV: 'production',
    TRUSTED_PROXY_CIDRS: '127.0.0.1/32,::1/128,172.28.0.0/16',
    CORS_ORIGIN: 'https://attendance.example.edu.vn',
    JWT_SECRET: 'a'.repeat(32),
    REFRESH_TOKEN_SECRET: 'b'.repeat(32),
    ATTENDANCE_QR_SECRET: 'c'.repeat(32),
    EMAIL_VERIFICATION_SECRET: 'd'.repeat(32),
  };

  it('uses only configured HTTPS origins in production', () => {
    expect(getProductionSecurityConfig(productionEnv)).toEqual({
      trustedProxyCidrs: ['127.0.0.1/32', '::1/128', '172.28.0.0/16'],
      allowedCorsOrigins: ['https://attendance.example.edu.vn'],
    });
  });

  it('rejects missing proxy trust configuration and placeholder secrets', () => {
    expect(() =>
      getProductionSecurityConfig({
        ...productionEnv,
        TRUSTED_PROXY_CIDRS: '',
      }),
    ).toThrow('TRUSTED_PROXY_CIDRS is required in production');
    expect(() =>
      getProductionSecurityConfig({
        ...productionEnv,
        JWT_SECRET: 'replace-with-a-long-random-secret',
      }),
    ).toThrow('JWT_SECRET must be a non-placeholder secret of 32+ bytes');
  });

  it('rejects insecure origins and enabled demo bypasses', () => {
    expect(() =>
      getProductionSecurityConfig({
        ...productionEnv,
        CORS_ORIGIN: 'http://attendance.example.edu.vn',
      }),
    ).toThrow('CORS_ORIGIN must contain HTTPS origins only');
    expect(() =>
      getProductionSecurityConfig({
        ...productionEnv,
        ENABLE_EXPO_GO_DEMO_ATTESTATION_BYPASS: 'true',
      }),
    ).toThrow('Test and demo bypasses are forbidden in production');
  });

  it('rejects reusing the same secret for access and refresh tokens in production', () => {
    expect(() =>
      getProductionSecurityConfig({
        ...productionEnv,
        REFRESH_TOKEN_SECRET: productionEnv.JWT_SECRET,
      }),
    ).toThrow(
      'JWT_SECRET and REFRESH_TOKEN_SECRET must be distinct in production',
    );
  });

  it('retains the local development origins outside production', () => {
    expect(
      getProductionSecurityConfig({
        NODE_ENV: 'development',
        CORS_ORIGIN: 'https://staging.example.edu.vn',
      }).allowedCorsOrigins,
    ).toContain('http://localhost:5173');
  });
});
