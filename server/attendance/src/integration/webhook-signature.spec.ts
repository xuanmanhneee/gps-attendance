import { createHmac } from 'node:crypto';

import {
  createWebhookSignature,
  stableJsonStringify,
} from './webhook-signature';

describe('webhook signature helpers', () => {
  it('signs the exact timestamp and raw JSON body using HMAC-SHA256', () => {
    const secret = 'integration-secret';
    const timestamp = '1730000000000';
    const rawBody = '{"type":"session.finalized"}';
    const expected = createHmac('sha256', secret)
      .update(`${timestamp}.${rawBody}`)
      .digest('hex');

    expect(createWebhookSignature(secret, timestamp, rawBody)).toBe(
      `sha256=${expected}`,
    );
  });

  it('serializes object keys consistently for webhook payloads', () => {
    expect(stableJsonStringify({ z: 1, nested: { b: 2, a: 1 } })).toBe(
      '{"nested":{"a":1,"b":2},"z":1}',
    );
  });
});
