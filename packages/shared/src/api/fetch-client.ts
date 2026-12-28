import type {
  ConditionalGetResult,
  HttpClient,
  TokenProvider,
} from './http-client';
import { ApiError, type ApiResponse } from './response';

const API_TIMEOUT = 30000;
const OVERLOADED_ERROR_CODE = 'ATTENDANCE_SYSTEM_OVERLOADED';

function parseRetryAfterMs(value: string | null, now: number): number | null {
  if (!value) {
    return null;
  }

  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds * 1000);
  }

  const retryAt = Date.parse(value);
  return Number.isFinite(retryAt) ? Math.max(0, retryAt - now) : null;
}

function waitForRetry(delayMs: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      const error = new Error('The operation was aborted');
      error.name = 'AbortError';
      reject(error);
      return;
    }

    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      const error = new Error('The operation was aborted');
      error.name = 'AbortError';
      reject(error);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export class FetchHttpClient implements HttpClient {
  constructor(
    private readonly baseUrl: string,
    private readonly getToken?: TokenProvider,
    private readonly onUnauthorized?: () => void,
    private readonly onServerTime?: (
      serverTimeMs: number,
      requestStartedAt: number,
      responseReceivedAt: number,
    ) => void,
    private readonly requestOptions: {
      credentials?: RequestCredentials;
      getCsrfToken?: () => string | null;
      getLocale?: () => 'vi' | 'en';
    } = {},
  ) {}

  async get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'GET' });
  }

  async getConditional<T>(
    path: string,
    etag?: string | null,
  ): Promise<ConditionalGetResult<T>> {
    const headers = etag ? { 'If-None-Match': etag } : undefined;
    return this.requestWithMetadata<T>(path, { method: 'GET', headers }, true);
  }

  async post<T>(
    path: string,
    body?: unknown,
    options?: { headers?: Record<string, string> },
  ): Promise<T> {
    return this.request<T>(path, {
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      headers: options?.headers,
    });
  }

  async patch<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  async put<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  async delete<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'DELETE' });
  }

  private async request<T>(path: string, options: RequestInit): Promise<T> {
    const result = await this.requestWithMetadata<T>(path, options, false);
    if (result.notModified) {
      throw new Error('Unexpected 304 response for a non-conditional request');
    }
    return result.data;
  }

  private async requestWithMetadata<T>(
    path: string,
    options: RequestInit,
    allowNotModified: boolean,
  ): Promise<ConditionalGetResult<T>> {
    const headers: Record<string, string> = {
      ...(options.body !== undefined
        ? { 'Content-Type': 'application/json' }
        : {}),
      'ngrok-skip-browser-warning': 'true',
      ...(options.headers as Record<string, string>),
    };
    const token = this.getToken?.();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    let requestPath: string;
    try {
      requestPath = new URL(
        path,
        this.baseUrl || 'http://localhost',
      ).pathname;
    } catch (error) {
      throw new ApiError(
        null,
        error instanceof Error ? error.message : 'Invalid API URL',
        0,
        undefined,
        this.requestOptions.getLocale?.() ?? 'vi',
      );
    }
    if (
      requestPath === '/v0/admin/auth/refresh' ||
      requestPath === '/v0/admin/auth/logout'
    ) {
      const csrfToken = this.requestOptions.getCsrfToken?.();
      if (csrfToken) {
        headers['X-CSRF-Token'] = csrfToken;
      }
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), API_TIMEOUT);
    const requestStartedAt = Date.now();

    try {
      let overloadRetried = false;
      while (true) {
        const response = await fetch(`${this.baseUrl}${path}`, {
          ...options,
          headers,
          credentials: this.requestOptions.credentials ?? 'same-origin',
          signal: controller.signal,
        });
        const responseReceivedAt = Date.now();
        const serverDate = response.headers.get('date');
        if (serverDate) {
          const serverTimeMs = Date.parse(serverDate);
          if (Number.isFinite(serverTimeMs)) {
            this.onServerTime?.(
              serverTimeMs,
              requestStartedAt,
              responseReceivedAt,
            );
          }
        }

        const responseEtag = response.headers.get('etag');
        if (allowNotModified && response.status === 304) {
          return { notModified: true, etag: responseEtag, data: null };
        }

        const result = (await response
          .json()
          .catch(() => null)) as ApiResponse<T> | null;

        if (!response.ok || !result || !result.success) {
          if (
            !overloadRetried &&
            response.status === 503 &&
            result &&
            !result.success &&
            result.code === OVERLOADED_ERROR_CODE
          ) {
            const retryAfterMs = parseRetryAfterMs(
              response.headers.get('retry-after'),
              Date.now(),
            );
            if (retryAfterMs !== null && retryAfterMs < API_TIMEOUT) {
              overloadRetried = true;
              await waitForRetry(retryAfterMs, controller.signal);
              continue;
            }
          }

          if (response.status === 401) {
            this.onUnauthorized?.();
          }

          if (result && !result.success) {
            throw new ApiError(
              result.code,
              result.message,
              response.status,
              parseRetryAfterMs(
                response.headers.get('retry-after'),
                Date.now(),
              ) ?? undefined,
              this.requestOptions.getLocale?.() ?? 'vi',
              requestPath.endsWith('/auth/login'),
            );
          }

          throw new ApiError(
            null,
            `API request failed: ${response.status}`,
            response.status,
            undefined,
            this.requestOptions.getLocale?.() ?? 'vi',
            requestPath.endsWith('/auth/login'),
          );
        }

        return { notModified: false, etag: responseEtag, data: result.data };
      }
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }

      const locale = this.requestOptions.getLocale?.() ?? 'vi';
      if (controller.signal.aborted) {
        throw new ApiError(
          null,
          error instanceof Error ? error.message : 'Request timed out',
          408,
          undefined,
          locale,
        );
      }

      if (error instanceof TypeError) {
        throw new ApiError(null, error.message, 0, undefined, locale);
      }

      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}
