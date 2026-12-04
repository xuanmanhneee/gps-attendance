import { HealthService } from './health.service';
import { HealthController } from './health.controller';
import { MonitoringService } from './monitoring.service';
import { FastifyHttpReply } from '../common/http/fastify-http.types';

describe('HealthController', () => {
  it('returns HTTP 503 with an overloaded queue health state', async () => {
    const healthService = {
      check: jest.fn().mockResolvedValue({
        status: 'overloaded',
        attemptQueue: { status: 'overloaded', backlog: 2_001 },
      }),
    };
    const controller = new HealthController(
      healthService as unknown as HealthService,
      {} as MonitoringService,
    );
    const response = {
      code: jest.fn().mockReturnThis(),
      send: jest.fn(),
    } as unknown as FastifyHttpReply;

    await controller.getHealth(response);

    expect(response.code).toHaveBeenCalledWith(503);
    expect(response.send).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'overloaded' }),
    );
  });

  it('serves the Prometheus metrics text on the health metrics route', async () => {
    const metrics =
      'attendance_attempt_queue_backlog 12\nattendance_batch_flush_duration_seconds_count 1\nattendance_checkin_db_reads_total 4\n';
    const monitoringService = {
      getMetricsText: jest.fn().mockResolvedValue(metrics),
    };
    const controller = new HealthController(
      {} as HealthService,
      monitoringService as unknown as MonitoringService,
    );
    const response = {
      header: jest.fn(),
      send: jest.fn(),
    } as unknown as FastifyHttpReply;

    await controller.getMetrics(response);

    expect(monitoringService.getMetricsText).toHaveBeenCalledTimes(1);
    expect(response.header).toHaveBeenCalledWith(
      'Content-Type',
      'text/plain; version=0.7.0; charset=utf-8',
    );
    expect(response.send).toHaveBeenCalledWith(metrics);
  });
});
