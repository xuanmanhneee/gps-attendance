import {
  ApiError,
  createHttpClient,
  type HttpClient,
  type LoginResponse,
} from '@gps-attendance/shared';

import {
  getAccessToken,
  getRefreshToken,
  getSessionVersion,
  removeTokens,
  saveTokens,
} from '../services/token';

const baseUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';
const authenticatedClient = createHttpClient(baseUrl, getAccessToken);

export const unauthenticatedHttpClient = createHttpClient(baseUrl);

let refreshPromise: Promise<void> | null = null;

let forbidden: (() => Promise<void>) | undefined;
let reloading = false;
export function subscribeForbidden(handler: () => Promise<void>) {
  forbidden = handler;
  return () => {
    forbidden = undefined;
  };
}

function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

async function refreshSession(): Promise<void> {
  if (refreshPromise) return refreshPromise;

  const refreshToken = getRefreshToken();
  refreshPromise = (async () => {
    if (!refreshToken) throw new Error('Missing refresh token');

    const nextTokens = await unauthenticatedHttpClient.post<LoginResponse>(
      '/v2/user/auth/refresh',
      { refreshToken },
    );
    if (getRefreshToken() !== refreshToken)
      throw new Error('Phiên đã thay đổi');
    await saveTokens(nextTokens);
  })();

  try {
    await refreshPromise;
  } catch (error) {
    // Chỉ xoá token khi refresh token bị từ chối (401) hoặc không còn. Lỗi
    // mạng / 5xx / timeout thì giữ token để lần sau còn thử lại được.
    if (
      getRefreshToken() === refreshToken &&
      (isUnauthorized(error) || !getRefreshToken())
    )
      await removeTokens();
    throw error;
  } finally {
    refreshPromise = null;
  }
}

async function requestWithRefresh<T>(
  request: () => Promise<T>,
  retry = true,
): Promise<T> {
  const version = getSessionVersion();
  const attemptedAccessToken = getAccessToken();

  const assertCurrent = () => {
    if (version !== getSessionVersion()) throw new Error('Phiên đã thay đổi');
  };
  const send = async () => {
    try {
      return await request();
    } catch (error) {
      if (
        version === getSessionVersion() &&
        error instanceof ApiError &&
        error.status === 403 &&
        forbidden &&
        !reloading
      ) {
        reloading = true;
        void forbidden().finally(() => {
          reloading = false;
        });
      }
      throw error;
    }
  };
  try {
    const result = await send();
    assertCurrent();
    return result;
  } catch (error) {
    if (version !== getSessionVersion() || !isUnauthorized(error)) throw error;

    try {
      // Một request khác có thể đã refresh trong khi request này còn đang bay.
      // Khi đó chỉ retry bằng access token mới, không xoay refresh token lần nữa.
      if (!attemptedAccessToken || getAccessToken() === attemptedAccessToken) {
        await refreshSession();
      }

      assertCurrent();
      if (!retry) throw new Error('Phiên đã làm mới. Hãy điểm danh lại.');
      const result = await send();
      assertCurrent();
      return result;
    } catch (retryError) {
      if (version === getSessionVersion() && isUnauthorized(retryError))
        await removeTokens();
      throw retryError;
    }
  }
}

export const httpClient: HttpClient = {
  get: <T>(path: string) =>
    requestWithRefresh(() => authenticatedClient.get<T>(path)),
  post: <T>(path: string, body?: unknown) =>
    requestWithRefresh(
      () => authenticatedClient.post<T>(path, body),
      path !== '/v2/attendance/check-in',
    ),
  put: <T>(path: string, body?: unknown) =>
    requestWithRefresh(() => authenticatedClient.put<T>(path, body)),
  patch: <T>(path: string, body?: unknown) =>
    requestWithRefresh(() => authenticatedClient.patch<T>(path, body)),
  delete: <T>(path: string) =>
    requestWithRefresh(() => authenticatedClient.delete<T>(path)),
};
