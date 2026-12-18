import type { HttpClient, TokenProvider } from './http-client';
import { ApiError, CommonErrorCode, type ApiResponse } from './response';

let synced: number | undefined;
export const serverNow = () =>
  synced === undefined ? Date.now() : Math.round(synced + performance.now());

const API_TIMEOUT = 30000;

export class FetchHttpClient implements HttpClient {
  constructor(
    private readonly baseUrl: string,
    private readonly getToken?: TokenProvider,
    private readonly onUnauthorized?: () => void,
  ) {}

  async get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'GET' });
  }

  async post<T>(path: string, body?: unknown): Promise<T> {
    const options = {
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    };
    const login =
      path === '/v0/user/auth/login' || path === '/v0/admin/auth/login';
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.request<T>(path, options);
      } catch (error) {
        if (
          !login ||
          attempt >= 2 ||
          !(error instanceof ApiError) ||
          error.status !== 503 ||
          error.code !== CommonErrorCode.SERVICE_UNAVAILABLE ||
          !error.retryAfterSeconds ||
          error.retryAfterSeconds < 0 ||
          error.retryAfterSeconds > 5
        ) {
          throw error;
        }
        const min = Math.max(2, error.retryAfterSeconds);
        const delay = (min + Math.random() * (5 - min)) * 1000;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  async put<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  async patch<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  async delete<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'DELETE',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  private async request<T>(path: string, options: RequestInit): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string>),
    };
    const token = this.getToken?.();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), API_TIMEOUT);

    try {
      let response: Response;
      try {
        const start = performance.now();
        response = await fetch(`${this.baseUrl}${path}`, {
          ...options,
          headers,
          signal: controller.signal,
        });
        const timestamp = Number(response.headers?.get?.('X-Server-Time'));
        const end = performance.now();
        if (
          timestamp > 0 &&
          Number.isFinite(timestamp) &&
          end >= start &&
          end - start < 5000
        )
          synced = timestamp - (start + end) / 2;
      } catch {
        // fetch chỉ reject khi không nhận được response: bị huỷ do timeout
        // hoặc lỗi mạng. Đổi thành ApiError để UI hiển thị thông báo thử lại.
        throw controller.signal.aborted
          ? new ApiError(
              CommonErrorCode.REQUEST_TIMEOUT,
              'Máy chủ phản hồi quá lâu. Vui lòng thử lại.',
              0,
            )
          : new ApiError(
              CommonErrorCode.NETWORK_ERROR,
              'Không kết nối được tới máy chủ. Vui lòng kiểm tra mạng và thử lại.',
              0,
            );
      }

      const result = (await response
        .json()
        .catch(() => null)) as ApiResponse<T> | null;

      if (!response.ok || !result || !result.success) {
        if (response.status === 401) {
          this.onUnauthorized?.();
        }

        if (result && !result.success) {
          throw new ApiError(
            result.code,
            result.message,
            response.status,
            Number(response.headers?.get?.('Retry-After')) || undefined,
          );
        }

        // Body không phải ApiResponse, ví dụ trang lỗi 502/504 của nginx khi quá tải
        throw new ApiError(
          CommonErrorCode.UNKNOWN_ERROR,
          response.status >= 500 || response.status === 429
            ? 'Máy chủ đang bận. Vui lòng thử lại sau ít phút.'
            : `API request failed: ${response.status}`,
          response.status,
        );
      }

      return result.data;
    } finally {
      clearTimeout(timeout);
    }
  }
}
