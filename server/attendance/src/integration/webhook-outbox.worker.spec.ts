import { createHmac } from 'node:crypto';
import { Test, TestingModule } from '@nestjs/testing';

import { RedisService } from '../redis/redis.service';
import {
  DueWebhookDelivery,
  IIntegrationRepository,
} from './integration.repository';
import { INTEGRATION_REPOSITORY } from './integration.token';
import { WebhookOutboxWorker } from './webhook-outbox.worker';

describe('WebhookOutboxWorker', () => {
  let moduleRef: TestingModule;
  let worker: WebhookOutboxWorker;
  let repository: jest.Mocked<IIntegrationRepository>;
  let redis: { set: jest.Mock; eval: jest.Mock };
  let fetchSpy: jest.SpyInstance;

  const delivery: DueWebhookDelivery = {
    id: 9,
    eventId: '4d1e8c22-6e8d-4c36-8de0-86b9077ef19d',
    eventType: 'session.finalized',
    payload: {
      eventId: '4d1e8c22-6e8d-4c36-8de0-86b9077ef19d',
      type: 'session.finalized',
      occurredAt: '2026-12-04T10:00:00.000Z',
      data: { externalId: 'CLASS-1', records: [] },
    },
    attempts: 0,
    webhookUrl: 'https://lms.example.test/webhooks/attendance',
    webhookSecret: 'webhook-secret',
  };

  beforeEach(async () => {
    repository = {
      findActiveClientByApiKeyHash: jest.fn().mockResolvedValue(null),
      findUnitByExternalCode: jest.fn().mockResolvedValue(null),
      upsertUnit: jest.fn(),
      findUserByCode: jest.fn().mockResolvedValue(null),
      findUsersByCodes: jest.fn().mockResolvedValue([]),
      findUsersByIds: jest.fn().mockResolvedValue([]),
      upsertUser: jest.fn().mockResolvedValue(undefined),
      findSessionByExternalId: jest.fn().mockResolvedValue(null),
      findDueWebhookDeliveries: jest.fn().mockResolvedValue([delivery]),
      updateWebhookAttempt: jest.fn().mockResolvedValue(undefined),
    };
    redis = {
      set: jest.fn().mockResolvedValue('OK'),
      eval: jest.fn().mockResolvedValue(1),
    };
    moduleRef = await Test.createTestingModule({
      providers: [
        WebhookOutboxWorker,
        { provide: INTEGRATION_REPOSITORY, useValue: repository },
        { provide: RedisService, useValue: redis },
      ],
    }).compile();
    worker = moduleRef.get(WebhookOutboxWorker);
    fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }));
  });

  afterEach(async () => {
    fetchSpy.mockRestore();
    await moduleRef.close();
  });

  it('sends a signed event and marks the outbox row delivered', async () => {
    await worker.processDue();

    const [url, options] = fetchSpy.mock.calls[0];
    expect(url).toBe(delivery.webhookUrl);
    const headers = new Headers(options?.headers);
    expect(headers.get('X-Event-Id')).toBe(delivery.eventId);
    expect(headers.get('X-Event-Type')).toBe('session.finalized');
    const timestamp = headers.get('X-Timestamp') ?? '';
    const rawBody = String(options?.body);
    const expectedSignature = createHmac('sha256', delivery.webhookSecret)
      .update(`${timestamp}.${rawBody}`)
      .digest('hex');
    expect(headers.get('X-Signature')).toBe(`sha256=${expectedSignature}`);
    expect(repository.updateWebhookAttempt).toHaveBeenCalledWith(
      delivery.id,
      expect.objectContaining({
        attempts: 1,
        status: 'delivered',
        lastStatusCode: 204,
        deliveredAt: expect.any(Date),
      }),
    );
    expect(redis.eval).toHaveBeenCalledTimes(1);
  });

  it('schedules a retry after a non-2xx webhook response', async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 503 }));

    await worker.processDue();

    expect(repository.updateWebhookAttempt).toHaveBeenCalledWith(
      delivery.id,
      expect.objectContaining({
        attempts: 1,
        status: 'pending',
        lastStatusCode: 503,
        lastError: 'Webhook returned HTTP 503',
        nextAttemptAt: expect.any(Date),
      }),
    );
  });

  it('stops retrying after the eighth failed delivery attempt', async () => {
    repository.findDueWebhookDeliveries.mockResolvedValueOnce([
      { ...delivery, attempts: 7 },
    ]);
    fetchSpy.mockResolvedValue(new Response(null, { status: 503 }));

    await worker.processDue();

    expect(repository.updateWebhookAttempt).toHaveBeenCalledWith(
      delivery.id,
      expect.objectContaining({
        attempts: 8,
        status: 'failed',
        lastStatusCode: 503,
      }),
    );
  });

  it('does not send a ninth delivery attempt', async () => {
    repository.findDueWebhookDeliveries.mockResolvedValueOnce([
      { ...delivery, attempts: 8 },
    ]);

    await worker.processDue();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(repository.updateWebhookAttempt).toHaveBeenCalledWith(
      delivery.id,
      expect.objectContaining({
        attempts: 8,
        status: 'failed',
        lastError: 'Maximum webhook delivery attempts reached',
      }),
    );
  });
});
