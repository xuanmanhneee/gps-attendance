import { Injectable, OnModuleDestroy } from '@nestjs/common';
import {
  collectDefaultMetrics,
  Counter,
  Gauge,
  Histogram,
  Registry,
} from 'prom-client';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { RedisService } from '../redis/redis.service';
import { checkInDatabaseReadCountKey } from '../attendance-sessions/attendance-session-cache';
import { getRegisteredPostgresPools } from '../common/database/postgres-pool';

export type CheckInStatus = 'VALID' | 'REVIEW' | 'REJECTED';
const ATTEMPT_QUEUE_KEY = 'attendance:attempts:queue';

@Injectable()
export class MonitoringService implements OnModuleDestroy {
  private readonly registry = new Registry();
  private readonly eventLoopDelay = monitorEventLoopDelay({ resolution: 20 });
  private lastEventLoopUtilization = performance.eventLoopUtilization();
  private readonly checkInOutcomes = new Counter({
    name: 'attendance_checkin_outcomes_total',
    help: 'Total attendance check-in outcomes by status',
    labelNames: ['status'],
    registers: [this.registry],
  });
  private readonly failureRatioGauge = new Gauge({
    name: 'attendance_checkin_failure_ratio',
    help: 'Failure ratio for attendance check-in attempts',
    registers: [this.registry],
  });
  private readonly eventLoopDelayP95Gauge = new Gauge({
    name: 'gps_attendance_event_loop_delay_p95_seconds',
    help: 'Event loop delay p95 since the previous metrics scrape',
    registers: [this.registry],
  });
  private readonly eventLoopDelayP99Gauge = new Gauge({
    name: 'gps_attendance_event_loop_delay_p99_seconds',
    help: 'Event loop delay p99 since the previous metrics scrape',
    registers: [this.registry],
  });
  private readonly eventLoopUtilizationGauge = new Gauge({
    name: 'gps_attendance_event_loop_utilization',
    help: 'Event loop utilization since the previous metrics scrape',
    registers: [this.registry],
  });
  private readonly postgresPoolConnections = new Gauge({
    name: 'gps_attendance_pg_pool_total_connections',
    help: 'Current total connections in the PostgreSQL client pool',
    labelNames: ['pool'],
    registers: [this.registry],
  });
  private readonly postgresPoolIdleConnections = new Gauge({
    name: 'gps_attendance_pg_pool_idle_connections',
    help: 'Current idle connections in the PostgreSQL client pool',
    labelNames: ['pool'],
    registers: [this.registry],
  });
  private readonly postgresPoolWaitingClients = new Gauge({
    name: 'gps_attendance_pg_pool_waiting_clients',
    help: 'Current clients waiting for a PostgreSQL connection',
    labelNames: ['pool'],
    registers: [this.registry],
  });
  private readonly postgresPoolAcquireWait = new Histogram({
    name: 'gps_attendance_pg_pool_acquire_wait_seconds',
    help: 'Time spent waiting for a PostgreSQL client pool connection',
    labelNames: ['pool'],
    buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
    registers: [this.registry],
  });
  private readonly attemptQueueBacklogGauge = new Gauge({
    name: 'attendance_attempt_queue_backlog',
    help: 'Current number of attempts waiting for asynchronous persistence',
    registers: [this.registry],
  });
  private readonly batchFlushDuration = new Histogram({
    name: 'attendance_batch_flush_duration_seconds',
    help: 'Duration of worker batch persistence to PostgreSQL in seconds',
    buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [this.registry],
  });
  private readonly checkInDatabaseReads = new Counter({
    name: 'attendance_checkin_db_reads_total',
    help: 'Database fallback reads performed by attendance check-in',
    registers: [this.registry],
  });
  private readonly httpRequestDuration = new Histogram({
    name: 'attendance_http_request_duration_seconds',
    help: 'HTTP handler duration by method, route, and status code',
    labelNames: ['method', 'route', 'status_code'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [this.registry],
  });
  private readonly outcomeCounts: Record<CheckInStatus, number> = {
    VALID: 0,
    REVIEW: 0,
    REJECTED: 0,
  };
  private reportedDatabaseReads = 0;

  constructor(private readonly redisService: RedisService) {
    this.eventLoopDelay.enable();
    collectDefaultMetrics({
      register: this.registry,
      prefix: 'gps_attendance_',
    });
  }

  recordCheckInOutcome(status: CheckInStatus): number {
    this.checkInOutcomes.inc({ status });
    this.outcomeCounts[status] += 1;

    const total = Object.values(this.outcomeCounts).reduce(
      (sum, value) => sum + value,
      0,
    );
    const ratio = total === 0 ? 0 : this.outcomeCounts.REJECTED / total;
    this.failureRatioGauge.set(ratio);

    return ratio;
  }

  recordBatchFlushDuration(durationSeconds: number): void {
    this.batchFlushDuration.observe(durationSeconds);
  }

  recordHttpRequestDuration(
    method: string,
    route: string,
    statusCode: number,
    durationSeconds: number,
  ): void {
    this.httpRequestDuration.observe(
      { method, route, status_code: String(statusCode) },
      durationSeconds,
    );
  }

  getAlertSummary() {
    const total = Object.values(this.outcomeCounts).reduce(
      (sum, value) => sum + value,
      0,
    );
    const rejected = this.outcomeCounts.REJECTED;
    const ratio = total === 0 ? 0 : rejected / total;
    const threshold = 0.35;

    return {
      status: ratio >= threshold ? 'alert' : 'ok',
      ratio,
      threshold,
      triggered: ratio >= threshold,
      total,
      rejected,
    };
  }

  async getMetricsText(): Promise<string> {
    const [attemptQueueBacklog, databaseReads] = await Promise.all([
      this.redisService.zcard(ATTEMPT_QUEUE_KEY),
      this.redisService.get(checkInDatabaseReadCountKey),
    ]);
    this.attemptQueueBacklogGauge.set(attemptQueueBacklog);
    this.syncDatabaseReadCounter(databaseReads);
    this.recordEventLoopMetrics();
    this.recordPostgresPoolMetrics();
    return this.registry.metrics();
  }

  getAlerts() {
    return this.getAlertSummary();
  }

  onModuleDestroy(): void {
    this.eventLoopDelay.disable();
  }

  private recordEventLoopMetrics(): void {
    const nanosecondsToSeconds = 1_000_000_000;
    this.eventLoopDelayP95Gauge.set(
      this.eventLoopDelay.percentile(95) / nanosecondsToSeconds,
    );
    this.eventLoopDelayP99Gauge.set(
      this.eventLoopDelay.percentile(99) / nanosecondsToSeconds,
    );
    this.eventLoopDelay.reset();

    const utilization = performance.eventLoopUtilization(
      this.lastEventLoopUtilization,
    );
    this.lastEventLoopUtilization = performance.eventLoopUtilization();
    this.eventLoopUtilizationGauge.set(utilization.utilization);
  }

  private recordPostgresPoolMetrics(): void {
    for (const { name, pool } of getRegisteredPostgresPools()) {
      this.postgresPoolConnections.set({ pool: name }, pool.totalCount);
      this.postgresPoolIdleConnections.set({ pool: name }, pool.idleCount);
      this.postgresPoolWaitingClients.set({ pool: name }, pool.waitingCount);
      for (const waitSeconds of pool.takeAcquisitionWaitSamples()) {
        this.postgresPoolAcquireWait.observe({ pool: name }, waitSeconds);
      }
    }
  }

  private syncDatabaseReadCounter(value: string | null): void {
    const currentCount = Number(value ?? 0);
    if (!Number.isSafeInteger(currentCount) || currentCount < 0) {
      throw new Error('Redis check-in database-read counter is invalid');
    }

    if (currentCount > this.reportedDatabaseReads) {
      this.checkInDatabaseReads.inc(currentCount - this.reportedDatabaseReads);
    }
    this.reportedDatabaseReads = currentCount;
  }
}
