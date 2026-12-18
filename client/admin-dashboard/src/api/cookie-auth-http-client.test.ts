import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createHttpClient } from '@gps-attendance/shared';

describe('admin cookie-auth HTTP client', () => {
  it('sends credentials and CSRF headers only for refresh and logout', async () => {
    const originalFetch = globalThis.fetch;
    const requests: RequestInit[] = [];
    globalThis.fetch = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      requests.push(init ?? {});
      return new Response(JSON.stringify({ success: true, data: null }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const client = createHttpClient(
        'https://api.example.test',
        undefined,
        undefined,
        undefined,
        {
          credentials: 'include',
          getCsrfToken: () => 'csrf-value',
        },
      );

      await client.post('/v0/admin/auth/refresh');
      await client.post('/v0/admin/auth/logout');
      await client.post('/v0/admin/auth/login', {});

      assert.equal(requests[0]?.credentials, 'include');
      assert.equal(requests[1]?.credentials, 'include');
      assert.equal(
        (requests[0]?.headers as Record<string, string>)['X-CSRF-Token'],
        'csrf-value',
      );
      assert.equal(
        (requests[1]?.headers as Record<string, string>)['X-CSRF-Token'],
        'csrf-value',
      );
      assert.equal(
        (requests[2]?.headers as Record<string, string>)['X-CSRF-Token'],
        undefined,
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
