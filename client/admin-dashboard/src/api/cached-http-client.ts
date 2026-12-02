import { createGetCache } from './get-cache.ts';

type HttpClient = {
  get<T>(path: string): Promise<T>;
  getConditional<T>(
    path: string,
    etag?: string | null,
  ): Promise<{
    notModified: boolean;
    etag: string | null;
    data: T | null;
  }>;
  post<T>(path: string, body?: unknown): Promise<T>;
  put<T>(path: string, body?: unknown): Promise<T>;
  patch<T>(path: string, body?: unknown): Promise<T>;
  delete<T>(path: string): Promise<T>;
};

export const createCachedHttpClient = (
  client: HttpClient,
  getToken: () => string | null,
) => {
  const cache = createGetCache();
  const clearGetCache = () => cache.clear();

  return {
    clearGetCache,

    get<T>(path: string): Promise<T> {
      cache.setScope(getToken());
      return cache.get(path, () => client.get<T>(path), 30_000);
    },

    getFresh<T>(path: string): Promise<T> {
      cache.setScope(getToken());
      return cache.get(path, () => client.get<T>(path), 30_000, true);
    },

    getConditional<T>(path: string, etag?: string | null) {
      cache.setScope(getToken());
      return client.getConditional<T>(path, etag);
    },

    async post<T>(path: string, body?: unknown): Promise<T> {
      const result = await client.post<T>(path, body);
      clearGetCache();
      return result;
    },

    async patch<T>(path: string, body?: unknown): Promise<T> {
      const result = await client.patch<T>(path, body);
      clearGetCache();
      return result;
    },

    async put<T>(path: string, body?: unknown): Promise<T> {
      const result = await client.put<T>(path, body);
      clearGetCache();
      return result;
    },

    async delete<T>(path: string): Promise<T> {
      const result = await client.delete<T>(path);
      clearGetCache();
      return result;
    },
  };
};
