import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createCachedHttpClient } from './cached-http-client.ts';

describe('cached HTTP client invalidation', () => {
  it('clears cached GET responses after a successful mutation', async () => {
    let response = 'before';
    const client = createCachedHttpClient(
      {
        get: async <T>() => response as T,
        getConditional: async <T>() => ({
          notModified: false,
          etag: null,
          data: response as T,
        }),
        post: async <T>() => ({ success: true } as T),
        put: async <T>() => ({ success: true } as T),
        patch: async <T>() => ({ success: true } as T),
        delete: async <T>() => ({ success: true } as T),
      },
      () => 'token',
    );

    assert.equal(await client.get<string>('/v0/units'), 'before');
    response = 'after';
    await client.put('/v0/units/1', { name: 'Updated' });
    assert.equal(await client.get<string>('/v0/units'), 'after');
  });

  it('clears cached GET responses after logout', async () => {
    let calls = 0;
    const client = createCachedHttpClient(
      {
        get: async <T>() => `response-${++calls}` as T,
        getConditional: async <T>() => ({
          notModified: false,
          etag: null,
          data: `response-${++calls}` as T,
        }),
        post: async <T>() => null as T,
        put: async <T>() => null as T,
        patch: async <T>() => null as T,
        delete: async <T>() => null as T,
      },
      () => 'token',
    );

    assert.equal(await client.get<string>('/v0/users/me'), 'response-1');
    await client.post('/v0/admin/auth/logout', { refreshToken: 'refresh' });
    assert.equal(await client.get<string>('/v0/users/me'), 'response-2');
  });

  it('passes conditional ETags through without caching a 304 response', async () => {
    const getConditional = async <T>(_path: string, etag?: string | null) => ({
      notModified: true,
      etag: etag ?? null,
      data: null as T | null,
    });
    const client = createCachedHttpClient(
      {
        get: async <T>() => ({ value: 'cached' }) as T,
        getConditional,
        post: async <T>() => null as T,
        put: async <T>() => null as T,
        patch: async <T>() => null as T,
        delete: async <T>() => null as T,
      },
      () => 'token',
    );

    await assert.doesNotReject(
      client.getConditional('/v0/attendance-sessions/1/live-attendance', '"v3"'),
    );
    assert.deepEqual(
      await client.getConditional(
        '/v0/attendance-sessions/1/live-attendance',
        '"v3"',
      ),
      { notModified: true, etag: '"v3"', data: null },
    );
  });
});
