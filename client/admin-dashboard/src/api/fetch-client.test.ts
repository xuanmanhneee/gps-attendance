import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { createHttpClient } from '@gps-attendance/shared';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('shared fetch HTTP client', () => {
  it('does not send a JSON content type for a bodyless DELETE request', async () => {
    let requestInit: RequestInit | undefined;
    globalThis.fetch = async (_input, init) => {
      requestInit = init;
      return Response.json({ success: true, data: null });
    };

    const client = createHttpClient('http://localhost');
    await client.delete<void>('/tags/1');

    assert.equal(new Headers(requestInit?.headers).has('content-type'), false);
    assert.equal(requestInit?.body, undefined);
  });

  it('keeps the JSON content type when a request has a body', async () => {
    let requestInit: RequestInit | undefined;
    globalThis.fetch = async (_input, init) => {
      requestInit = init;
      return Response.json({ success: true, data: null });
    };

    const client = createHttpClient('http://localhost');
    await client.post('/tags', { name: 'test' });

    assert.equal(
      new Headers(requestInit?.headers).get('content-type'),
      'application/json',
    );
    assert.equal(requestInit?.body, JSON.stringify({ name: 'test' }));
  });
});
