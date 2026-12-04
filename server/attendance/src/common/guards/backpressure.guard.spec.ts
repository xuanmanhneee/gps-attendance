import { ExecutionContext, HttpException } from '@nestjs/common';
import { AttendanceCheckInErrorCode } from '@gps-attendance/shared';
import { FastifyHttpReply } from '../http/fastify-http.types';
import { HealthService } from '../../health/health.service';
import { BackpressureGuard } from './backpressure.guard';

describe('BackpressureGuard', () => {
  let healthService: { getAttemptQueueBackpressureState: jest.Mock };
  let response: { header: jest.Mock };
  let guard: BackpressureGuard;
  let context: ExecutionContext;

  beforeEach(() => {
    healthService = {
      getAttemptQueueBackpressureState: jest.fn(),
    };
    response = { header: jest.fn() };
    context = {
      switchToHttp: () => ({
        getResponse: () => response as unknown as FastifyHttpReply,
      }),
    } as ExecutionContext;
    guard = new BackpressureGuard(healthService as unknown as HealthService);
  });

  it('returns 503 with Retry-After when the queue exceeds the threshold', async () => {
    healthService.getAttemptQueueBackpressureState.mockResolvedValue({
      backlog: 2_001,
      threshold: 2_000,
      overloaded: true,
    });

    let thrown: unknown;
    try {
      await guard.canActivate(context);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(HttpException);
    expect((thrown as HttpException).getStatus()).toBe(503);
    expect((thrown as HttpException).getResponse()).toMatchObject({
      code: AttendanceCheckInErrorCode.SYSTEM_OVERLOADED,
    });
    expect(response.header).toHaveBeenCalledWith('Retry-After', '5');
  });

  it('allows check-in when the queue is at or below the threshold', async () => {
    healthService.getAttemptQueueBackpressureState.mockResolvedValue({
      backlog: 2_000,
      threshold: 2_000,
      overloaded: false,
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(response.header).not.toHaveBeenCalled();
  });
});
