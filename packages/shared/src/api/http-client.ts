export interface HttpClient {
  get<T>(path: string): Promise<T>;
  getConditional<T>(
    path: string,
    etag?: string | null,
  ): Promise<ConditionalGetResult<T>>;
  post<T>(
    path: string,
    body?: unknown,
    options?: { headers?: Record<string, string> },
  ): Promise<T>;
  patch<T>(path: string, body?: unknown): Promise<T>;
  put<T>(path: string, body?: unknown): Promise<T>;
  patch<T>(path: string, body?: unknown): Promise<T>;
  delete<T>(path: string): Promise<T>;
}

export type TokenProvider = () => string | null | undefined;

export type ConditionalGetResult<T> =
  | { notModified: true; etag: string | null; data: null }
  | { notModified: false; etag: string | null; data: T };
