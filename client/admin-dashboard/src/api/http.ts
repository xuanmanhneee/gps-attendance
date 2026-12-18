import {
  ApiError,
  createHttpClient,
  type HttpClient,
  type LoginResponse,
} from '@gps-attendance/shared';
import { tokenService } from '../services/token.service';
import { createGetCache } from './get-cache';

const baseUrl = import.meta.env.VITE_API_BASE_URL;
const authenticatedClient = createHttpClient(baseUrl, () => tokenService.get());
const accessClient = createHttpClient('', () => tokenService.get());
const clientFor = (path: string) =>
  path.startsWith('/access/v2/') ? accessClient : authenticatedClient;
const anonymousClient = createHttpClient(baseUrl);
let refreshPromise: Promise<void> | null = null;
const getCache = createGetCache();
const getTtlMs = (path: string) =>
  path.startsWith('/v2/attendance-sessions') ||
  path.startsWith('/v2/attendance/sessions/')
    ? 10_000
    : 60_000;

export const clearGetCache = () => getCache.clear();

const get = <T>(path: string, fresh = false): Promise<T> => {
  if (
    path.endsWith('/qr') ||
    path.includes('/live?') ||
    path.endsWith('/operations')
  )
    return withRefresh(path, () => clientFor(path).get<T>(path));
  getCache.setScope(tokenService.get());
  return getCache.get(
    path,
    () => withRefresh(path, () => clientFor(path).get<T>(path)),
    getTtlMs(path),
    fresh,
  );
};

const mutate = async <T>(
  path: string,
  request: () => Promise<T>,
): Promise<T> => {
  const result = await withRefresh(path, request);
  getCache.clear();
  return result;
};

const refreshAccessToken = (): Promise<void> => {
  if (!refreshPromise) {
    const refreshToken = tokenService.getRefresh();
    if (!refreshToken) return Promise.reject(new Error('No refresh token'));

    refreshPromise = anonymousClient
      .post<LoginResponse>('/v2/admin/auth/refresh', { refreshToken })
      .then((tokens) => {
        if (tokenService.getRefresh() !== refreshToken) {
          throw new Error('Remembered login changed during refresh');
        }
        tokenService.set(tokens.accessToken, tokens.refreshToken);
      })
      .finally(() => {
        refreshPromise = null;
      });
  }

  return refreshPromise;
};

const withRefresh = async <T>(
  path: string,
  request: () => Promise<T>,
): Promise<T> => {
  const send = async () => {
    const token = tokenService.get();
    try {
      return await request();
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 403 &&
        tokenService.get() === token
      ) {
        clearGetCache();
        if (path !== '/v2/users/me' && !path.endsWith('/v2/admin/auth/access'))
          window.dispatchEvent(new Event('auth:forbidden'));
      }
      throw error;
    }
  };
  try {
    return await send();
  } catch (error) {
    if (
      !(error instanceof ApiError) ||
      error.status !== 401 ||
      path === '/v2/admin/auth/logout' ||
      !tokenService.getRefresh()
    ) {
      throw error;
    }

    const refreshToken = tokenService.getRefresh();
    try {
      await refreshAccessToken();
    } catch (refreshError) {
      if (
        refreshError instanceof ApiError &&
        refreshError.status === 401 &&
        tokenService.getRefresh() === refreshToken
      ) {
        tokenService.remove();
        window.dispatchEvent(new Event('auth:expired'));
      }
      throw refreshError;
    }

    return send();
  }
};

export const httpClient = {
  get: <T>(path: string) => get<T>(path),
  getFresh: <T>(path: string) => get<T>(path, true),
  postQuery: <T>(path: string, body: unknown) =>
    withRefresh(path, () => clientFor(path).post<T>(path, body)),
  post: <T>(path: string, body?: unknown) =>
    mutate(path, () => clientFor(path).post<T>(path, body)),
  put: <T>(path: string, body?: unknown) =>
    mutate(path, () => clientFor(path).put<T>(path, body)),
  patch: <T>(path: string, body?: unknown) =>
    mutate(path, () => clientFor(path).patch<T>(path, body)),
  delete: <T>(path: string, body?: unknown) =>
    mutate(path, () => clientFor(path).delete<T>(path, body)),
} satisfies HttpClient & {
  getFresh: HttpClient['get'];
  postQuery: HttpClient['post'];
};
