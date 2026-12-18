import { createHttpClient } from '@gps-attendance/shared';

import { createCachedHttpClient } from './cached-http-client';
import { createRefreshableHttpClient } from './refreshable-http-client';
import { tokenService } from '../services/token.service';
import { csrfTokenService } from '../services/csrf-token.service';

const defaultApiBaseUrl =
  import.meta.env.DEV && typeof window !== 'undefined'
    ? `http://${window.location.hostname}:3000`
    : 'http://127.0.0.1:3000';
const apiBaseUrl =
  import.meta.env.VITE_API_BASE_URL?.trim() || defaultApiBaseUrl;

const getToken = () => tokenService.get();
const baseClient = createHttpClient(
  apiBaseUrl,
  getToken,
  undefined,
  undefined,
  {
    credentials: 'include',
    getCsrfToken: () => csrfTokenService.get(),
  },
);
const refreshableClient = createRefreshableHttpClient(
  baseClient,
  () => baseClient.post<WebAuthResponse>('/v0/admin/auth/refresh'),
  () => tokenService.getRefresh(),
  (session) => {
    tokenService.replace(session.accessToken);
    csrfTokenService.set(session.csrfToken);
  },
  () => window.dispatchEvent(new Event('auth:expired')),
);

export const httpClient = createCachedHttpClient(refreshableClient, getToken);
export const clearGetCache = httpClient.clearGetCache;

export interface WebAuthResponse {
  accessToken: string;
  csrfToken: string;
}
