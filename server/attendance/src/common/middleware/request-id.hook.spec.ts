import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { registerRequestIdHook, RequestWithId } from './request-id.hook';

describe('Fastify request ID hook', () => {
  it('should generate a new UUID if x-request-id is missing', () => {
    const hooks: Array<
      (request: object, reply: { header: jest.Mock }) => Promise<void>
    > = [];
    const app = {
      getHttpAdapter: () => ({
        getInstance: () => ({
          addHook: (_name: string, hook: (request: object, reply: { header: jest.Mock }) => Promise<void>) =>
            hooks.push(hook),
        }),
      }),
    } as unknown as NestFastifyApplication;
    registerRequestIdHook(app);

    const req = { headers: {} } as RequestWithId & {
      headers: Record<string, string | string[] | undefined>;
    };
    const res = { header: jest.fn() };
    return hooks[0](req, res).then(() => {
      expect(req.requestId).toBeDefined();
      expect(typeof req.requestStartedAtNs).toBe('bigint');
      expect(typeof req.requestId).toBe('string');
      expect(res.header).toHaveBeenCalledWith('X-Request-ID', req.requestId);
    });
  });

  it('should preserve incoming x-request-id', async () => {
    const customId = 'client-custom-req-id-12345';
    const hooks: Array<
      (request: object, reply: { header: jest.Mock }) => Promise<void>
    > = [];
    const app = {
      getHttpAdapter: () => ({
        getInstance: () => ({
          addHook: (_name: string, hook: (request: object, reply: { header: jest.Mock }) => Promise<void>) =>
            hooks.push(hook),
        }),
      }),
    } as unknown as NestFastifyApplication;
    registerRequestIdHook(app);

    const req = {
      headers: { 'x-request-id': customId },
    } as RequestWithId & {
      headers: Record<string, string | string[] | undefined>;
    };
    const res = { header: jest.fn() };

    await hooks[0](req, res);
    expect(req.requestId).toBe(customId);
    expect(res.header).toHaveBeenCalledWith('X-Request-ID', customId);
  });
});
