import { createHttpClient, type LoginResponse } from '@gps-attendance/shared';

import { createCachedHttpClient } from './cached-http-client';
import { createRefreshableHttpClient } from './refreshable-http-client';
import { tokenService } from '../services/token.service';

const apiBaseUrl =
  import.meta.env.VITE_API_BASE_URL?.trim() || 'http://127.0.0.1:3000';

const getToken = () => tokenService.get();
const baseClient = createHttpClient(apiBaseUrl, getToken);
const refreshableClient = createRefreshableHttpClient(
  baseClient,
  (refreshToken) =>
    baseClient.post<LoginResponse>('/v0/admin/auth/refresh', { refreshToken }),
  () => tokenService.getRefresh(),
  (session) => tokenService.replace(session.accessToken, session.refreshToken),
  () => window.dispatchEvent(new Event('auth:expired')),
);

export const httpClient = createCachedHttpClient(refreshableClient, getToken);
export const clearGetCache = httpClient.clearGetCache;
