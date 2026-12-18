import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ApiError, type HttpClient } from '@gps-attendance/shared';

import { createRefreshableHttpClient } from './refreshable-http-client.ts';

const unauthorized = () => new ApiError(null, 'Access token expired', 401);
type WebAuthSession = { accessToken: string; csrfToken: string };

const createMockClient = (
  get: <T>(path: string) => Promise<T>,
  post: <T>(path: string, body?: unknown) => Promise<T> = async <T>() =>
    null as T,
): HttpClient => ({
  get,
  getConditional: async <T>() => ({
    notModified: false,
    etag: null,
    data: null as T,
  }),
  post,
  patch: async <T>() => null as T,
  put: async <T>() => null as T,
  delete: async <T>() => null as T,
});

describe('refreshable HTTP client', () => {
  it('refreshes an expired access token and retries the request', async () => {
    let accessToken = 'expired-access';
    let hasRefreshSession = true;
    let refreshCalls = 0;
    let unauthorizedCalls = 0;
    const client = createRefreshableHttpClient(
      createMockClient(async <T>() => {
        if (accessToken === 'expired-access') {
          throw unauthorized();
        }
        return 'profile' as T;
      }),
      async (): Promise<WebAuthSession> => {
        refreshCalls += 1;
        return { accessToken: 'new-access', csrfToken: 'csrf-2' };
      },
      () => (hasRefreshSession ? 'cookie' : null),
      (session) => {
        accessToken = session.accessToken;
        hasRefreshSession = Boolean(session.csrfToken);
      },
      () => {
        unauthorizedCalls += 1;
      },
    );

    assert.equal(await client.get<string>('/v0/users/me'), 'profile');
    assert.equal(refreshCalls, 1);
    assert.equal(accessToken, 'new-access');
    assert.equal(hasRefreshSession, true);
    assert.equal(unauthorizedCalls, 0);
  });

  it('shares one refresh request between concurrent unauthorized calls', async () => {
    let accessToken = 'expired-access';
    let hasRefreshSession = true;
    let refreshCalls = 0;
    let resolveRefresh!: (session: WebAuthSession) => void;
    const pendingRefresh = new Promise<WebAuthSession>((resolve) => {
      resolveRefresh = resolve;
    });
    const client = createRefreshableHttpClient(
      createMockClient(async <T>(path) => {
        if (accessToken === 'expired-access') {
          throw unauthorized();
        }
        return path as T;
      }),
      () => {
        refreshCalls += 1;
        return pendingRefresh;
      },
      () => (hasRefreshSession ? 'cookie' : null),
      (session) => {
        accessToken = session.accessToken;
      },
      () => assert.fail('Unexpected unauthorized callback'),
    );

    const first = client.get<string>('/first');
    const second = client.get<string>('/second');
    await Promise.resolve();
    resolveRefresh({ accessToken: 'new-access', csrfToken: 'csrf-2' });

    assert.deepEqual(await Promise.all([first, second]), ['/first', '/second']);
    assert.equal(refreshCalls, 1);
  });

  it('does not refresh login endpoints when credentials are rejected', async () => {
    let refreshCalls = 0;
    let unauthorizedCalls = 0;
    const client = createRefreshableHttpClient(
      createMockClient(
        async <T>() => null as T,
        async <T>() => {
          throw unauthorized();
        },
      ),
      async () => {
        refreshCalls += 1;
        return { accessToken: 'new-access', csrfToken: 'csrf-2' };
      },
      () => 'refresh-1',
      () => undefined,
      () => {
        unauthorizedCalls += 1;
      },
    );

    await assert.rejects(
      client.post('/v0/admin/auth/login'),
      (error: unknown) => error instanceof ApiError && error.status === 401,
    );
    assert.equal(refreshCalls, 0);
    assert.equal(unauthorizedCalls, 0);
  });
});
