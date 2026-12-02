import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { randomUUID } from 'node:crypto';

export const REQUEST_ID_HEADER = 'x-request-id';

export interface RequestWithId {
  requestId?: string;
  requestStartedAtNs?: bigint;
}

export function registerRequestIdHook(app: NestFastifyApplication): void {
  app.getHttpAdapter().getInstance().addHook('onRequest', async (request, reply) => {
    const requestWithId = request as typeof request & RequestWithId;
    requestWithId.requestStartedAtNs = process.hrtime.bigint();
    const existingId = request.headers[REQUEST_ID_HEADER];
    const requestId =
      typeof existingId === 'string' && existingId.trim().length > 0
        ? existingId
        : randomUUID();

    requestWithId.requestId = requestId;
    reply.header('X-Request-ID', requestId);
  });
}
