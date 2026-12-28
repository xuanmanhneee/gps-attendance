import { MonitoringService } from './monitoring.service';
import {
  InstrumentedPgPool,
  registerPostgresPool,
} from '../common/database/postgres-pool';

describe('MonitoringService', () => {
  const createRedisMock = (databaseReads: string | null = '0') =>
    ({
      zcard: jest.fn().mockResolvedValue(0),
      get: jest.fn().mockResolvedValue(databaseReads),
    }) as never;
  const createPrismaMock = () =>
    ({
      attendanceCheckInOutbox: {
        count: jest.fn().mockResolvedValue(0),
        findFirst: jest.fn().mockResolvedValue(null),
      },
    }) as never;

  it('should trigger alert when check-in rejection ratio is too high', () => {
    const service = new MonitoringService(
      createRedisMock(),
      createPrismaMock(),
    );

    service.recordCheckInOutcome('REJECTED');
    service.recordCheckInOutcome('VALID');
    service.recordCheckInOutcome('REJECTED');
    service.recordCheckInOutcome('REJECTED');

    const summary = service.getAlertSummary();

    expect(summary.ratio).toBeCloseTo(0.75, 2);
    expect(summary.triggered).toBe(true);
    expect(summary.threshold).toBe(0.35);
  });

  it('exports Event Loop delay and utilization metrics', async () => {
    const service = new MonitoringService(
      createRedisMock(),
      createPrismaMock(),
    );

    try {
      const metrics = await service.getMetricsText();

      expect(metrics).toContain('gps_attendance_event_loop_delay_p95_seconds');
      expect(metrics).toContain('gps_attendance_event_loop_delay_p99_seconds');
      expect(metrics).toContain('gps_attendance_event_loop_utilization');
    } finally {
      service.onModuleDestroy();
    }
  });

  it('exports queue backlog, database reads, batch flush, and HTTP metrics', async () => {
    const redis = createRedisMock('3') as {
      zcard: jest.Mock;
      get: jest.Mock;
    };
    redis.zcard.mockResolvedValue(17);
    const service = new MonitoringService(redis as never, createPrismaMock());

    try {
      service.recordBatchFlushDuration(0.125);
      service.recordHttpRequestDuration(
        'POST',
        '/v0/attendance/check-in',
        200,
        0.2,
      );

      const metrics = await service.getMetricsText();

      expect(metrics).toContain('attendance_attempt_queue_backlog 17');
      expect(metrics).toContain('attendance_checkin_db_reads_total 3');
      expect(metrics).toContain('attendance_checkin_outbox_backlog 0');
      expect(metrics).toContain('attendance_checkin_outbox_oldest_age_seconds 0');
      expect(metrics).toContain(
        'attendance_batch_flush_duration_seconds_count 1',
      );
      expect(metrics).toContain(
        'attendance_http_request_duration_seconds_count',
      );

      await service.getMetricsText();
      const secondScrape = await service.getMetricsText();
      expect(secondScrape).toContain('attendance_checkin_db_reads_total 3');
      expect(redis.get).toHaveBeenCalledTimes(3);
    } finally {
      service.onModuleDestroy();
    }
  });

  it('caches outbox gauge database queries across rapid scrapes', async () => {
    const prisma = {
      attendanceCheckInOutbox: {
        count: jest.fn().mockResolvedValue(4),
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const service = new MonitoringService(createRedisMock(), prisma as never);

    try {
      const first = await service.getMetricsText();
      const second = await service.getMetricsText();

      expect(first).toContain('attendance_checkin_outbox_backlog 4');
      expect(second).toContain('attendance_checkin_outbox_backlog 4');
      expect(prisma.attendanceCheckInOutbox.count).toHaveBeenCalledTimes(3);
      expect(prisma.attendanceCheckInOutbox.findFirst).toHaveBeenCalledTimes(1);
    } finally {
      service.onModuleDestroy();
    }
  });

  it('exports PostgreSQL pool usage and acquisition wait metrics', async () => {
    const pool = {
      totalCount: 4,
      idleCount: 1,
      waitingCount: 2,
      takeAcquisitionWaitSamples: () => [0.012, 0.025],
    } as InstrumentedPgPool;
    const unregisterPool = registerPostgresPool('test', pool);
    const service = new MonitoringService(
      createRedisMock(),
      createPrismaMock(),
    );

    try {
      const metrics = await service.getMetricsText();

      expect(metrics).toContain(
        'gps_attendance_pg_pool_total_connections{pool="test"} 4',
      );
      expect(metrics).toContain(
        'gps_attendance_pg_pool_idle_connections{pool="test"} 1',
      );
      expect(metrics).toContain(
        'gps_attendance_pg_pool_waiting_clients{pool="test"} 2',
      );
      expect(metrics).toContain(
        'gps_attendance_pg_pool_acquire_wait_seconds_count{pool="test"} 2',
      );
    } finally {
      unregisterPool();
      service.onModuleDestroy();
    }
  });
});
