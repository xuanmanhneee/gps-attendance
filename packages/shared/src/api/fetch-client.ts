import type {
  ConditionalGetResult,
  HttpClient,
  TokenProvider,
} from './http-client';
import { ApiError, type ApiResponse } from './response';

const API_TIMEOUT = 30000;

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
  ) {}

  async get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'GET' });
  }

  async getConditional<T>(
    path: string,
    etag?: string | null,
  ): Promise<ConditionalGetResult<T>> {
    const headers = etag ? { 'If-None-Match': etag } : undefined;
    return this.requestWithMetadata<T>(
      path,
      { method: 'GET', headers },
      true,
    );
  }

  async post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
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

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), API_TIMEOUT);
    const requestStartedAt = Date.now();

    try {
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...options,
        headers,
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
        if (response.status === 401) {
          this.onUnauthorized?.();
        }

        if (result && !result.success) {
          throw new ApiError(result.code, result.message, response.status);
        }

        throw new Error(`API request failed: ${response.status}`);
      }

      return { notModified: false, etag: responseEtag, data: result.data };
    } finally {
      clearTimeout(timeout);
    }
  }
}
