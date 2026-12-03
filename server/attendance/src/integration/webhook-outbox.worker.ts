import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type { IntegrationSessionFinalizedEvent } from '@gps-attendance/shared';

import { RedisService } from '../redis/redis.service';
import type { DueWebhookDelivery } from './integration.repository';
import type { IIntegrationRepository } from './integration.repository';
import { INTEGRATION_REPOSITORY } from './integration.token';
import { createWebhookSignature, stableJsonStringify } from './webhook-signature';
import { shouldRunBackgroundWorkers } from '../app-role';

const WEBHOOK_TIMEOUT_MS = 10_000;
const MAX_WEBHOOK_ATTEMPTS = 8;
const WEBHOOK_LOCK_TTL_SECONDS = 30;
const POLL_INTERVAL_MS = 1_000;
const MAX_DELIVERIES_PER_POLL = 25;

@Injectable()
export class WebhookOutboxWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WebhookOutboxWorker.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;

  constructor(
    @Inject(INTEGRATION_REPOSITORY)
    private readonly repository: IIntegrationRepository,
    private readonly redisService: RedisService,
  ) {}

  onModuleInit(): void {
    if (!shouldRunBackgroundWorkers()) return;
    this.timer = setInterval(() => {
      void this.processDue().catch((error: unknown) => {
        this.logger.error(
          `Webhook outbox poll failed: ${this.errorMessage(error)}`,
        );
      });
    }, POLL_INTERVAL_MS);
    void this.processDue().catch((error: unknown) => {
      this.logger.error(
        `Initial webhook outbox poll failed: ${this.errorMessage(error)}`,
      );
    });
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async processDue(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const deliveries = await this.repository.findDueWebhookDeliveries(
        new Date(),
        MAX_DELIVERIES_PER_POLL,
      );
      for (const delivery of deliveries) {
        await this.processDelivery(delivery);
      }
    } finally {
      this.running = false;
    }
  }

  private async processDelivery(
    delivery: DueWebhookDelivery,
  ): Promise<void> {
    const lockKey = `integration:webhook-delivery:${delivery.id}`;
    const lockToken = randomUUID();
    const locked = await this.redisService.set(lockKey, lockToken, {
      ttlSec: WEBHOOK_LOCK_TTL_SECONDS,
      ifNotExists: true,
    });
    if (locked !== 'OK') return;

    try {
      await this.deliver(delivery);
    } finally {
      await this.redisService.eval(
        `if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end`,
        [lockKey],
        [lockToken],
      );
    }
  }

  private async deliver(delivery: DueWebhookDelivery): Promise<void> {
    const now = new Date();
    if (delivery.attempts >= MAX_WEBHOOK_ATTEMPTS) {
      await this.repository.updateWebhookAttempt(delivery.id, {
        attempts: MAX_WEBHOOK_ATTEMPTS,
        status: 'failed',
        nextAttemptAt: now,
        lastStatusCode: null,
        lastError: 'Maximum webhook delivery attempts reached',
        deliveredAt: null,
      });
      return;
    }
    const nextAttemptNumber = delivery.attempts + 1;
    let statusCode: number | null = null;
    let failure: string | null = null;
    let payload: IntegrationSessionFinalizedEvent;
    let rawBody: string;

    try {
      payload = this.validatePayload(delivery);
      this.validateWebhookUrl(delivery.webhookUrl);
      rawBody = stableJsonStringify(payload);
    } catch (error) {
      failure = this.errorMessage(error);
      await this.recordPermanentFailure(
        delivery,
        nextAttemptNumber,
        now,
        statusCode,
        failure,
      );
      return;
    }

    const timestamp = String(now.getTime());
    try {
      const response = await fetch(delivery.webhookUrl, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/json',
          'X-Event-Id': delivery.eventId,
          'X-Event-Type': 'session.finalized',
          'X-Timestamp': timestamp,
          'X-Signature': createWebhookSignature(
            delivery.webhookSecret,
            timestamp,
            rawBody,
          ),
        },
        body: rawBody,
        signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      });
      statusCode = response.status;
      if (response.status < 200 || response.status >= 300) {
        failure = `Webhook returned HTTP ${response.status}`;
      }
    } catch (error) {
      failure = this.errorMessage(error);
    }

    if (failure === null) {
      await this.repository.updateWebhookAttempt(delivery.id, {
        attempts: nextAttemptNumber,
        status: 'delivered',
        nextAttemptAt: now,
        lastStatusCode: statusCode,
        lastError: null,
        deliveredAt: now,
      });
      return;
    }

    await this.recordFailure(
      delivery,
      nextAttemptNumber,
      now,
      statusCode,
      failure,
    );
  }

  private async recordFailure(
    delivery: DueWebhookDelivery,
    attempts: number,
    now: Date,
    statusCode: number | null,
    message: string,
  ): Promise<void> {
    const terminal = attempts >= MAX_WEBHOOK_ATTEMPTS;
    const backoffMs = Math.min(1_000 * 2 ** (attempts - 1), 60_000);
    await this.repository.updateWebhookAttempt(delivery.id, {
      attempts,
      status: terminal ? 'failed' : 'pending',
      nextAttemptAt: terminal ? now : new Date(now.getTime() + backoffMs),
      lastStatusCode: statusCode,
      lastError: message.slice(0, 1000),
      deliveredAt: null,
    });
    this.logger.warn(
      `Webhook delivery ${delivery.eventId} failed (${attempts}/${MAX_WEBHOOK_ATTEMPTS}): ${message}`,
    );
  }

  private async recordPermanentFailure(
    delivery: DueWebhookDelivery,
    attempts: number,
    now: Date,
    statusCode: number | null,
    message: string,
  ): Promise<void> {
    await this.repository.updateWebhookAttempt(delivery.id, {
      attempts,
      status: 'failed',
      nextAttemptAt: now,
      lastStatusCode: statusCode,
      lastError: message.slice(0, 1000),
      deliveredAt: null,
    });
    this.logger.error(
      `Webhook delivery ${delivery.eventId} cannot be sent: ${message}`,
    );
  }

  private validatePayload(
    delivery: DueWebhookDelivery,
  ): IntegrationSessionFinalizedEvent {
    const payload = delivery.payload;
    if (
      typeof payload !== 'object' ||
      payload === null ||
      !('eventId' in payload) ||
      !('type' in payload) ||
      !('occurredAt' in payload) ||
      !('data' in payload) ||
      delivery.eventType !== 'session.finalized' ||
      payload.eventId !== delivery.eventId ||
      payload.type !== 'session.finalized' ||
      typeof payload.occurredAt !== 'string' ||
      typeof payload.data !== 'object' ||
      payload.data === null ||
      !('externalId' in payload.data) ||
      !('records' in payload.data) ||
      typeof payload.data.externalId !== 'string' ||
      !Array.isArray(payload.data.records)
    ) {
      throw new Error(`Invalid payload for webhook delivery ${delivery.id}`);
    }
    return payload as IntegrationSessionFinalizedEvent;
  }

  private validateWebhookUrl(rawUrl: string): void {
    const url = new URL(rawUrl);
    const localHttpAllowed =
      process.env.NODE_ENV !== 'production' &&
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
    if (url.protocol !== 'https:' && !localHttpAllowed) {
      throw new Error('Webhook URL must use HTTPS outside local development');
    }
    if (url.username || url.password) {
      throw new Error('Webhook URL must not contain embedded credentials');
    }
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Unknown webhook error';
  }
}
