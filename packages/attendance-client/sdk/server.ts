export * from './http';
import {
  ApiError,
  CommonErrorCode,
  isActingUser,
  type ApiResponse,
  type ActingUser,
  type GrantChange,
  type PermissionGrant,
  type UserPermissions,
  validGrants,
} from './http';
export type SyncResult = {
  created: number;
  updated: number;
  unchanged: number;
  failed: { key: string; code: string; message: string }[];
};
export type SessionInput = {
  externalId: string;
  title: string;
  openAt: string;
  closeAt: string;
  latitude: number;
  longitude: number;
  radius: number;
  participantCodes: string[];
};
type Summary = { externalId: string; status: string; participantCount: number };
type Options = {
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
};

function external(id: string) {
  if (!id || id.trim() !== id || id === '.' || id === '..' || id.length > 100)
    throw new TypeError('Invalid externalId');
  return '/sessions/' + encodeURIComponent(id);
}
export function createIntegrationClient(options: Options) {
  const base = new URL(options.baseUrl);
  if (
    base.protocol !== 'https:' ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    !/^([a-f0-9]{64})$/.test(options.apiKey)
  )
    throw new TypeError('Invalid connection');
  const send = options.fetch ?? fetch;
  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    actor?: ActingUser,
  ): Promise<T> {
    const headers: Record<string, string> = {
      'x-api-key': options.apiKey,
      'content-type': 'application/json',
    };
    if (
      actor !== undefined ||
      (method !== 'PUT' && !path.startsWith('/users/'))
    ) {
      if (!isActingUser(actor)) throw new TypeError('Invalid delegation');
      headers['X-Attendance-Delegation'] = JSON.stringify(actor).replace(
        /[^\x20-\x7e]/g,
        (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
      );
    }
    const url = base.href.replace(/\/$/, '') + '/v2/integration' + path;
    const init = { method, headers, body: JSON.stringify(body) };
    const attempts =
      method === 'GET' ||
      method === 'PUT' ||
      path === '/analytics/query' ||
      /^\/sessions\/[^/]+\/cancel$/.test(path)
        ? 3
        : 1;
    for (let n = 1; ; n++) {
      try {
        const response = await send(url, {
          ...init,
          redirect: 'error',
          signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
        });
        const result = (await response
          .json()
          .catch(() => null)) as ApiResponse<T> | null;
        if (!response.ok || !result?.success)
          throw new ApiError(
            result?.success === false ? result.code : null,
            result?.success === false
              ? result.message
              : 'Invalid Attendance response',
            response.status,
          );
        return result.data;
      } catch (error) {
        const failure =
          error instanceof ApiError
            ? error
            : new ApiError(
                error instanceof Error && error.name === 'TimeoutError'
                  ? CommonErrorCode.REQUEST_TIMEOUT
                  : CommonErrorCode.NETWORK_ERROR,
                'Attendance request failed',
                0,
              );
        if (
          n >= attempts ||
          (failure.status !== 0 &&
            failure.status !== 429 &&
            failure.status < 500)
        )
          throw failure;
        await new Promise((resolve) =>
          setTimeout(resolve, 200 * 2 ** (n - 1) + Math.random() * 100),
        );
      }
    }
  }
  function permissionsPath(code: string) {
    if (!isActingUser({ subject: code }) || code === '.' || code === '..')
      throw new TypeError('Invalid user code');
    return '/users/' + encodeURIComponent(code) + '/permissions';
  }
  return {
    getPermissions: (code: string) =>
      request<UserPermissions>('GET', permissionsPath(code)),
    updatePermissions: (
      code: string,
      grants: PermissionGrant[],
      mode: GrantChange = 'replace',
    ) => {
      if (!validGrants(grants)) throw new TypeError('Invalid grants');
      return request<UserPermissions>('PUT', permissionsPath(code), {
        mode,
        grants,
      });
    },
    syncUnits: (
      units: {
        externalCode: string;
        name: string;
        parentCode?: string | null;
      }[],
    ) => request<SyncResult>('PUT', '/units', { units }),
    syncUsers: (
      users: { code: string; fullname: string; unitCode: string }[],
    ) => request<SyncResult>('PUT', '/users', { users }),
    syncTags: (
      tags: {
        externalCode: string;
        name: string;
        organizerCode: string;
        participantCodes: string[];
      }[],
    ) => request<SyncResult>('PUT', '/tags', { tags }),
    createSession: (actor: ActingUser, input: SessionInput) =>
      request<Summary>('POST', '/sessions', input, actor),
    session: (actor: ActingUser, id: string) =>
      request<
        Summary & {
          finalized: boolean;
          title: string;
          openAt: string;
          closeAt: string;
        }
      >('GET', external(id), undefined, actor),
    records: (actor: ActingUser, id: string) =>
      request<{
        externalId: string;
        finalized: boolean;
        records: {
          code: string;
          fullname: string;
          status: string;
          checkedInAt: string | null;
        }[];
      }>('GET', external(id) + '/records', undefined, actor),
    cancel: (actor: ActingUser, id: string) =>
      request<{ externalId: string; status: string }>(
        'POST',
        external(id) + '/cancel',
        undefined,
        actor,
      ),
    analytics: (
      actor: ActingUser,
      query: {
        externalIds: string[];
        scope: 'all' | 'finalized';
        skip?: number;
      },
    ) =>
      request<{
        rows: Record<string, unknown>[];
        sessions: Record<string, unknown>[];
      }>('POST', '/analytics/query', query, actor),
    mobile(
      actor: ActingUser,
      method: 'GET' | 'POST',
      path: string,
      body?: unknown,
    ) {
      const [route, ...parts] = path.split('?');
      if (
        parts.length > 1 ||
        (parts.length && route !== '/attendance-sessions/me') ||
        (method === 'GET' &&
          (body !== undefined ||
            !['/users/me', '/attendance-sessions/me'].includes(route))) ||
        (method === 'POST' &&
          !['/attendance/challenge', '/attendance/check-in'].includes(route)) ||
        !['GET', 'POST'].includes(method)
      )
        throw new TypeError('Invalid mobile route');
      const params = new URLSearchParams(parts[0]);
      for (const key of params.keys())
        if (
          !['before', 'limit', 'scope', 'from', 'until'].includes(key) ||
          params.getAll(key).length !== 1
        )
          throw new TypeError('Invalid query');
      return request<unknown>(
        method,
        '/mobile' + route + (params.size ? '?' + params : ''),
        body,
        actor,
      );
    },
  };
}
