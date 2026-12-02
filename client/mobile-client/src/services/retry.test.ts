import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isRetryableApiError, withExponentialBackoff } from './retry';

describe('profile request retry policy', () => {
  it('retries transient server failures with bounded exponential jitter', async () => {
    let attempts = 0;
    const waits: number[] = [];

    const result = await withExponentialBackoff(
      async () => {
        attempts += 1;
        if (attempts < 3) throw { status: 503 };
        return 'profile';
      },
      {
        random: () => 0,
        wait: async (milliseconds) => {
          waits.push(milliseconds);
        },
      },
    );

    assert.equal(result, 'profile');
    assert.equal(attempts, 3);
    assert.deepEqual(waits, [125, 250]);
  });

  it('does not retry non-transient client errors', async () => {
    let attempts = 0;
    const invalidRequest = { status: 400 };

    await assert.rejects(
      withExponentialBackoff(
        async () => {
          attempts += 1;
          throw invalidRequest;
        },
        { wait: async () => undefined },
      ),
      (error) => error === invalidRequest,
    );

    assert.equal(attempts, 1);
    assert.equal(isRetryableApiError(invalidRequest), false);
  });
});
