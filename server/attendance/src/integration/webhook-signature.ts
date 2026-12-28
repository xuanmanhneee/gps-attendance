import { createHmac } from 'node:crypto';
import { stableJsonStringify } from '../common/serialization/stable-json';

export { stableJsonStringify } from '../common/serialization/stable-json';

export function createWebhookSignature(
  secret: string,
  timestamp: string,
  rawBody: string,
): string {
  const digest = createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  return `sha256=${digest}`;
}
