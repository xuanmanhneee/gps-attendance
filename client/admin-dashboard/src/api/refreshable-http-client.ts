import {
  ApiError,
  type ConditionalGetResult,
  type HttpClient,
  type LoginResponse,
} from '@gps-attendance/shared';

const isUnauthorized = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.status === 401;

export const createRefreshableHttpClient = (
  client: HttpClient,
  refreshSession: (refreshToken: string) => Promise<LoginResponse>,
  getRefreshToken: () => string | null,
  saveSession: (session: LoginResponse) => void,
  onUnauthorized: () => void,
): HttpClient => {
  let refreshInFlight: Promise<LoginResponse> | null = null;

  const refresh = (refreshToken: string): Promise<LoginResponse> => {
    if (!refreshInFlight) {
      refreshInFlight = refreshSession(refreshToken)
        .then((session) => {
          if (getRefreshToken() === refreshToken) {
            saveSession(session);
          }
          return session;
        })
        .catch((error: unknown) => {
          if (isUnauthorized(error)) {
            onUnauthorized();
          }
          throw error;
        })
        .finally(() => {
          refreshInFlight = null;
        });
    }

    return refreshInFlight;
  };

  const execute = async <T>(
    path: string,
    operation: () => Promise<T>,
  ): Promise<T> => {
    if (path.startsWith('/v0/admin/auth/')) {
      return operation();
    }

    try {
      return await operation();
    } catch (error) {
      if (!isUnauthorized(error)) {
        throw error;
      }

      const refreshToken = getRefreshToken();
      if (!refreshToken) {
        onUnauthorized();
        throw error;
      }

      await refresh(refreshToken);

      try {
        return await operation();
      } catch (retryError) {
        if (isUnauthorized(retryError)) {
          onUnauthorized();
        }
        throw retryError;
      }
    }
  };

  return {
    get<T>(path: string): Promise<T> {
      return execute(path, () => client.get<T>(path));
    },

    getConditional<T>(
      path: string,
      etag?: string | null,
    ): Promise<ConditionalGetResult<T>> {
      return execute(path, () => client.getConditional<T>(path, etag));
    },

    post<T>(path: string, body?: unknown): Promise<T> {
      return execute(path, () => client.post<T>(path, body));
    },

    patch<T>(path: string, body?: unknown): Promise<T> {
      return execute(path, () => client.patch<T>(path, body));
    },

    put<T>(path: string, body?: unknown): Promise<T> {
      return execute(path, () => client.put<T>(path, body));
    },

    delete<T>(path: string): Promise<T> {
      return execute(path, () => client.delete<T>(path));
    },
  };
};
