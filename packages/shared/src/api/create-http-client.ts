import { FetchHttpClient } from './fetch-client';
import type { TokenProvider } from './http-client';
export function createHttpClient(
  baseUrl: string,
  getToken?: TokenProvider,
  onUnauthorized?: () => void,
  onServerTime?: (
    serverTimeMs: number,
    requestStartedAt: number,
    responseReceivedAt: number,
  ) => void,
  requestOptions?: {
    credentials?: RequestCredentials;
    getCsrfToken?: () => string | null;
    getLocale?: () => 'vi' | 'en';
  },
) {
  return new FetchHttpClient(
    baseUrl,
    getToken,
    onUnauthorized,
    onServerTime,
    requestOptions,
  );
}
