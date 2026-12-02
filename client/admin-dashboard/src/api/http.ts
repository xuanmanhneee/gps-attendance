import { createHttpClient } from '@gps-attendance/shared';

import { createCachedHttpClient } from './cached-http-client';

const apiBaseUrl =
  import.meta.env.VITE_API_BASE_URL?.trim() || 'http://127.0.0.1:3001';

const getToken = () =>
  sessionStorage.getItem('token') ?? localStorage.getItem('token');
const client = createHttpClient(apiBaseUrl, getToken, () => {
  window.dispatchEvent(new Event('auth:expired'));
});

export const httpClient = createCachedHttpClient(client, getToken);
export const clearGetCache = httpClient.clearGetCache;
