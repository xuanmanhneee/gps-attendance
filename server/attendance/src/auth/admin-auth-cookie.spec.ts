import { ForbiddenException } from '@nestjs/common';
import {
  assertCsrfToken,
  clearAdminAuthCookies,
  isAdminAuthRememberMe,
  newCsrfToken,
  setAdminAuthCookies,
} from './admin-auth-cookie';

describe('admin auth cookies', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  it('sets an HttpOnly Secure refresh cookie and a readable CSRF cookie', () => {
    process.env.NODE_ENV = 'production';
    const header = jest.fn();
    const response = { header } as never;
    const csrfToken = newCsrfToken();

    setAdminAuthCookies(response, 'refresh-token', csrfToken, true);

    const [refreshCookie, csrfCookie, rememberCookie] = header.mock
      .calls[0][1] as string[];
    expect(refreshCookie).toContain('gps_admin_refresh=refresh-token');
    expect(refreshCookie).toContain('HttpOnly');
    expect(refreshCookie).toContain('Secure');
    expect(refreshCookie).toContain('SameSite=Lax');
    expect(refreshCookie).toContain('Max-Age=1209600');
    expect(csrfCookie).toContain(`gps_admin_csrf=${csrfToken}`);
    expect(csrfCookie).not.toContain('HttpOnly');
    expect(csrfCookie).toContain('Secure');
    expect(rememberCookie).toContain('gps_admin_remember=1');
    expect(rememberCookie).toContain('Max-Age=1209600');
    expect(isAdminAuthRememberMe('gps_admin_remember=1')).toBe(true);
    expect(isAdminAuthRememberMe('gps_admin_remember=0')).toBe(false);
  });

  it('requires a matching double-submit CSRF token', () => {
    const token = newCsrfToken();

    expect(() =>
      assertCsrfToken(`gps_admin_csrf=${token}`, token),
    ).not.toThrow();
    expect(() =>
      assertCsrfToken(`gps_admin_csrf=${token}`, newCsrfToken()),
    ).toThrow(ForbiddenException);
    expect(() => assertCsrfToken(undefined, token)).toThrow(ForbiddenException);
  });

  it('clears both admin cookies on logout', () => {
    const header = jest.fn();

    clearAdminAuthCookies({ header } as never);

    const cookies = header.mock.calls[0][1] as string[];
    expect(cookies).toHaveLength(3);
    expect(cookies.every((cookie) => cookie.includes('Max-Age=0'))).toBe(true);
    expect(cookies[0]).toContain('HttpOnly');
  });
});
