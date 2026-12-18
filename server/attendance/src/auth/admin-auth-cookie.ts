import { randomBytes, timingSafeEqual } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import { AuthErrorCode } from '@gps-attendance/shared';
import type { FastifyHttpReply } from '../common/http/fastify-http.types';

const REFRESH_COOKIE = 'gps_admin_refresh';
const CSRF_COOKIE = 'gps_admin_csrf';
const REMEMBER_COOKIE = 'gps_admin_remember';
const COOKIE_PATH = '/v0/admin/auth';

function cookieBase(): string {
  return `Path=${COOKIE_PATH}; SameSite=Lax${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`;
}

export function getCookie(
  cookieHeader: string | undefined,
  name: string,
): string | undefined {
  for (const part of cookieHeader?.split(';') ?? []) {
    const cookie = part.trim();
    const separator = cookie.indexOf('=');
    if (separator > 0 && cookie.slice(0, separator) === name) {
      return cookie.slice(separator + 1);
    }
  }
  return undefined;
}

export function newCsrfToken(): string {
  return randomBytes(32).toString('base64url');
}

export function setAdminAuthCookies(
  response: FastifyHttpReply,
  refreshToken: string,
  csrfToken: string,
  rememberMe: boolean,
): void {
  const maxAge = rememberMe ? '; Max-Age=1209600' : '';
  response.header('Set-Cookie', [
    `${REFRESH_COOKIE}=${refreshToken}; ${cookieBase()}; HttpOnly${maxAge}`,
    `${CSRF_COOKIE}=${csrfToken}; ${cookieBase()}${maxAge}`,
    `${REMEMBER_COOKIE}=${rememberMe ? '1' : '0'}; ${cookieBase()}; HttpOnly${maxAge}`,
  ]);
}

export function isAdminAuthRememberMe(
  cookieHeader: string | undefined,
): boolean {
  return getCookie(cookieHeader, REMEMBER_COOKIE) === '1';
}

export function setCsrfCookie(response: FastifyHttpReply, token: string): void {
  response.header('Set-Cookie', `${CSRF_COOKIE}=${token}; ${cookieBase()}`);
}

export function clearAdminAuthCookies(response: FastifyHttpReply): void {
  response.header('Set-Cookie', [
    `${REFRESH_COOKIE}=; ${cookieBase()}; HttpOnly; Max-Age=0`,
    `${CSRF_COOKIE}=; ${cookieBase()}; Max-Age=0`,
    `${REMEMBER_COOKIE}=; ${cookieBase()}; HttpOnly; Max-Age=0`,
  ]);
}

export function assertCsrfToken(
  cookieHeader: string | undefined,
  headerToken: string | undefined,
): void {
  const cookieToken = getCookie(cookieHeader, CSRF_COOKIE);
  if (
    !cookieToken ||
    !headerToken ||
    !/^[A-Za-z0-9_-]{43}$/.test(cookieToken) ||
    !/^[A-Za-z0-9_-]{43}$/.test(headerToken)
  ) {
    throw new ForbiddenException({
      code: AuthErrorCode.CSRF_TOKEN_INVALID,
      message: 'CSRF token is missing or invalid',
    });
  }

  const cookieBytes = Buffer.from(cookieToken);
  const headerBytes = Buffer.from(headerToken);
  if (
    cookieBytes.length !== headerBytes.length ||
    !timingSafeEqual(cookieBytes, headerBytes)
  ) {
    throw new ForbiddenException({
      code: AuthErrorCode.CSRF_TOKEN_INVALID,
      message: 'CSRF token is missing or invalid',
    });
  }
}
