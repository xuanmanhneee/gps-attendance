import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';

import { REVIEW_RESOLUTION_WINDOW_MS } from '../attendance-record/attendance-review.constants';
import { AttendanceRecordsService } from '../attendance-record/attendance-records.service';
import { RedisService } from '../redis/redis.service';
import { ATTENDANCE_SESSION_REPOSITORY } from './attendance-session.token';
import type { IAttendanceSessionRepository } from './attendance-session.repository';
import { shouldRunBackgroundWorkers } from '../app-role';
import { PolicyLoaderService } from '../common/policy/policy-loader.service';

const RECONCILIATION_GRACE_MS = 2 * 60 * 1000;
const RECONCILIATION_BATCH_SIZE = 50;
const LEASE_KEY = 'attendance:flush-reconciler:lease';
const LEASE_TTL_SECONDS = 120;
const LEASE_RENEWAL_MS = 30_000;

const RENEW_LEASE_SCRIPT = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
return redis.call('PEXPIRE', KEYS[1], ARGV[2])
`;

const RELEASE_LEASE_SCRIPT = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
return redis.call('DEL', KEYS[1])
`;

@Injectable()
export class SessionFlushReconcilerService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(SessionFlushReconcilerService.name);
  private running = false;
  private workerInterval: ReturnType<typeof setInterval> | undefined;

  constructor(
    @Inject(ATTENDANCE_SESSION_REPOSITORY)
    private readonly sessionRepository: IAttendanceSessionRepository,
    private readonly attendanceRecordsService: AttendanceRecordsService,
    private readonly redisService: RedisService,
    private readonly policyLoaderService?: PolicyLoaderService,
  ) {}

  onModuleInit(): void {
    if (!shouldRunBackgroundWorkers()) return;
    this.workerInterval = setInterval(() => {
      void this.reconcileOnInterval();
    }, 60_000);
  }

  onModuleDestroy(): void {
    if (this.workerInterval) clearInterval(this.workerInterval);
  }

  async reconcileOnInterval(): Promise<void> {
    try {
      await this.reconcileDueSessions();
    } catch (error) {
      this.logger.error(
        `Session flush reconciliation failed: ${this.errorMessage(error)}`,
      );
    }
  }

  async reconcileDueSessions(now = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    const leaseToken = randomUUID();
    let renewal: ReturnType<typeof setInterval> | undefined;
    let leaseOwned = false;

    try {
      const acquired = await this.redisService.set(LEASE_KEY, leaseToken, {
        ttlSec: LEASE_TTL_SECONDS,
        ifNotExists: true,
      });
      if (acquired !== 'OK') return 0;
      leaseOwned = true;

      renewal = setInterval(() => {
        void this.redisService
          .eval(
            RENEW_LEASE_SCRIPT,
            [LEASE_KEY],
            [leaseToken, String(LEASE_TTL_SECONDS * 1000)],
          )
          .then((result) => {
            if (Number(result) !== 1) leaseOwned = false;
          })
          .catch((error: unknown) => {
            leaseOwned = false;
            this.logger.error(
              `Could not renew session flush reconciler lease: ${this.errorMessage(error)}`,
            );
          });
      }, LEASE_RENEWAL_MS);
      renewal.unref();

      const cutoff = new Date(
        now.getTime() -
          (this.policyLoaderService?.policy.reviewResolution.windowMs ??
            REVIEW_RESOLUTION_WINDOW_MS) -
          RECONCILIATION_GRACE_MS,
      );
      const dueSessionIds =
        await this.sessionRepository.findUnfinalizedSessionsDueForFlush(
          cutoff,
          RECONCILIATION_BATCH_SIZE,
        );

      let flushedCount = 0;
      for (const sessionId of dueSessionIds) {
        if (!leaseOwned) break;
        try {
          await this.attendanceRecordsService.flushSession(sessionId);
          flushedCount += 1;
        } catch (error) {
          this.logger.error(
            `Could not reconcile attendance session ${sessionId}: ${this.errorMessage(error)}`,
          );
        }
      }
      return flushedCount;
    } finally {
      if (renewal) clearInterval(renewal);
      if (leaseOwned) {
        await this.redisService.eval(
          RELEASE_LEASE_SCRIPT,
          [LEASE_KEY],
          [leaseToken],
        );
      }
      this.running = false;
    }
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Unknown error';
  }
}
