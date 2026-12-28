import Constants from 'expo-constants';
import {
  getUserFacingApiErrorMessage,
  type ApiErrorLocale,
} from '@gps-attendance/shared';
import { observeServerTime } from '../services/server-clock';

const configuredApiUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
const metroHost = Constants.expoConfig?.hostUri?.split(':')[0];
const apiHost = metroHost === 'localhost' ? '127.0.0.1' : metroHost;

export const BASE_URL =
  configuredApiUrl ||
  (apiHost ? `http://${apiHost}:3000` : 'http://127.0.0.1:3000');

export const API_TIMEOUT = 30000; // 30 seconds

interface RequestOptions extends RequestInit {
  headers?: Record<string, string>;
}

export class ApiRequestError extends Error {
  public readonly technicalMessage: string;

  constructor(
    technicalMessage: string,
    public readonly status: number,
    public readonly code: string | null = null,
    isLoginRequest = false,
  ) {
    const locale: ApiErrorLocale = 'vi';
    super(
      getUserFacingApiErrorMessage(code, status, locale, isLoginRequest),
    );
    this.name = 'ApiRequestError';
    this.technicalMessage = technicalMessage;
  }
}

const isApiErrorResponse = (
  value: unknown,
): value is { success: false; code?: string; message?: string } =>
  typeof value === 'object' &&
  value !== null &&
  'success' in value &&
  value.success === false;

async function request<T>(
  path: string,
  options: RequestOptions = {},
  token?: string,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'ngrok-skip-browser-warning': 'true',
    ...options.headers,
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), API_TIMEOUT);
  const requestStartedAt = Date.now();

  try {
    let response: Response;
    try {
      response = await fetch(`${BASE_URL}${path}`, {
        ...options,
        headers,
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new ApiRequestError('Request timed out', 408);
      }
      if (error instanceof TypeError) {
        throw new ApiRequestError(error.message, 0);
      }
      throw error;
    }

    const responseReceivedAt = Date.now();
    const serverDate = response.headers.get('date');
    if (serverDate) {
      const serverTimeMs = Date.parse(serverDate);
      if (Number.isFinite(serverTimeMs)) {
        observeServerTime(serverTimeMs, requestStartedAt, responseReceivedAt);
      }
    }

    let result: unknown;
    try {
      result = await response.json();
    } catch (error) {
      if (response.ok) {
        throw new ApiRequestError(
          error instanceof Error ? error.message : 'Invalid server response',
          response.status,
          null,
        );
      }
      result = null;
    }

    if (!response.ok || isApiErrorResponse(result)) {
      const errorResponse = isApiErrorResponse(result) ? result : null;
      throw new ApiRequestError(
        errorResponse?.message ?? `HTTP ${response.status}`,
        response.status,
        errorResponse?.code ?? null,
        path.endsWith('/auth/login'),
      );
    }

    return result as T;
  } catch (error) {
    if (error instanceof ApiRequestError) {
      throw error;
    }

    if (controller.signal.aborted) {
      throw new ApiRequestError('Request timed out', 408);
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export const http = {
  get<T>(path: string, token?: string): Promise<T> {
    return request<T>(path, { method: 'GET' }, token);
  },

  post<T>(
    path: string,
    body: unknown,
    token?: string,
    headers?: Record<string, string>,
  ): Promise<T> {
    return request<T>(
      path,
      {
        method: 'POST',
        body: JSON.stringify(body),
        headers,
      },
      token,
    );
  },

  put<T>(
    path: string,
    body: unknown,
    token?: string,
  ): Promise<T> {
    return request<T>(
      path,
      {
        method: 'PUT',
        body: JSON.stringify(body),
      },
      token,
    );
  },

  delete<T>(path: string, token?: string): Promise<T> {
    return request<T>(path, { method: 'DELETE' }, token);
  },
};
