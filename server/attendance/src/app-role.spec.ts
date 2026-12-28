import { RedisAttendanceCheckInStore } from './attendance-check-in/infra/redis/redis-attendance-check-in.store';
import { SessionFlushReconcilerService } from './attendance-sessions/session-flush-reconciler.service';
import { WebhookOutboxWorker } from './integration/webhook-outbox.worker';
import { RedisJobSchedulerService } from './job-scheduler/redis-job-scheduler.service';
import { getAppRole } from './app-role';

describe('background worker application role', () => {
  const originalRole = process.env.APP_ROLE;
  const services = [
    new RedisAttendanceCheckInStore({} as never, {} as never, {} as never),
    new SessionFlushReconcilerService({} as never, {} as never, {} as never),
    new RedisJobSchedulerService(
      {} as never,
      {
        create: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
      } as never,
    ),
    new WebhookOutboxWorker(
      { findDueWebhookDeliveries: jest.fn().mockResolvedValue([]) } as never,
      {} as never,
    ),
  ];

  afterEach(() => {
    if (originalRole === undefined) {
      delete process.env.APP_ROLE;
    } else {
      process.env.APP_ROLE = originalRole;
    }
    jest.useRealTimers();
  });

  it('defaults to all and rejects unsupported roles', () => {
    expect(getAppRole(undefined)).toBe('all');
    expect(getAppRole('api')).toBe('api');
    expect(getAppRole('worker')).toBe('worker');
    expect(() => getAppRole('web')).toThrow('APP_ROLE must be one of');
  });

  it('does not register background timers in api role and starts them in worker role', async () => {
    jest.useFakeTimers();
    process.env.APP_ROLE = 'api';
    for (const service of services) service.onModuleInit();
    expect(jest.getTimerCount()).toBe(0);

    process.env.APP_ROLE = 'worker';
    for (const service of services) service.onModuleInit();
    expect(jest.getTimerCount()).toBe(4);
    await Promise.resolve();

    for (const service of services) service.onModuleDestroy();
    expect(jest.getTimerCount()).toBe(0);
  });
});
