/// <reference types="jest" />

import { createHash } from 'node:crypto';
import {
  UnprocessableEntityException,
} from '@nestjs/common';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { registerRequestIdHook } from '../src/common/middleware/request-id.hook';

import { ApiExceptionFilter } from '../src/common/filters/api-exception.filter';
import { RedisService } from '../src/redis/redis.service';
import {
  IIntegrationRepository,
  IntegrationClientCredential,
} from '../src/integration/integration.repository';
import { IntegrationApiKeyGuard } from '../src/integration/integration-api-key.guard';
import { IntegrationController } from '../src/integration/integration.controller';
import { INTEGRATION_REPOSITORY } from '../src/integration/integration.token';
import { IntegrationService } from '../src/integration/integration.service';

describe('Integration API (e2e)', () => {
  let app: NestFastifyApplication;
  let repository: jest.Mocked<IIntegrationRepository>;
  let redis: { eval: jest.Mock };
  let integrationService: {
    syncUnits: jest.Mock;
    syncUsers: jest.Mock;
    createSession: jest.Mock;
    getSession: jest.Mock;
    getSessionRecords: jest.Mock;
    cancelSession: jest.Mock;
  };
  const apiKey = 'test-integration-key';
  const client: IntegrationClientCredential = {
    id: 17,
    apiKeyHash: createHash('sha256').update(apiKey).digest('hex'),
    rateLimitPerMin: 60,
  };

  beforeAll(async () => {
    repository = {
      findActiveClientByApiKeyHash: jest.fn().mockResolvedValue(client),
      findUnitByExternalCode: jest.fn().mockResolvedValue(null),
      upsertUnit: jest.fn(),
      findUserByCode: jest.fn().mockResolvedValue(null),
      findUsersByCodes: jest.fn().mockResolvedValue([]),
      findUsersByIds: jest.fn().mockResolvedValue([]),
      upsertUser: jest.fn().mockResolvedValue(undefined),
      findSessionByExternalId: jest.fn().mockResolvedValue(null),
      findDueWebhookDeliveries: jest.fn().mockResolvedValue([]),
      updateWebhookAttempt: jest.fn().mockResolvedValue(undefined),
    };
    redis = { eval: jest.fn().mockResolvedValue([1, 0]) };
    integrationService = {
      syncUnits: jest.fn().mockResolvedValue({
        created: 1,
        updated: 0,
        unchanged: 0,
        failed: [],
      }),
      syncUsers: jest.fn().mockResolvedValue({
        created: 1,
        updated: 0,
        unchanged: 0,
        failed: [],
      }),
      createSession: jest.fn().mockResolvedValue({
        created: true,
        session: {
          externalId: 'CLASS-1',
          title: 'Systems',
          status: 'pending',
          openAt: '2027-01-01T10:00:00.000Z',
          closeAt: '2027-01-01T11:00:00.000Z',
          finalized: false,
          participantCount: 1,
        },
      }),
      getSession: jest.fn().mockResolvedValue({
        externalId: 'CLASS-1',
        title: 'Systems',
        status: 'pending',
        openAt: '2027-01-01T10:00:00.000Z',
        closeAt: '2027-01-01T11:00:00.000Z',
        finalized: false,
        participantCount: 1,
      }),
      getSessionRecords: jest.fn().mockResolvedValue({
        externalId: 'CLASS-1',
        finalized: false,
        records: [],
      }),
      cancelSession: jest.fn().mockResolvedValue({
        externalId: 'CLASS-1',
        title: 'Systems',
        status: 'cancelled',
        openAt: '2027-01-01T10:00:00.000Z',
        closeAt: '2027-01-01T11:00:00.000Z',
        finalized: false,
        participantCount: 1,
      }),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [IntegrationController],
      providers: [
        IntegrationApiKeyGuard,
        { provide: INTEGRATION_REPOSITORY, useValue: repository },
        { provide: RedisService, useValue: redis },
        { provide: IntegrationService, useValue: integrationService },
      ],
    }).compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter({ bodyLimit: 1_048_576, skipMiddie: true }),
    );
    registerRequestIdHook(app);
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('authenticates, applies the limiter and preserves Retry-After on 429', async () => {
    await request(app.getHttpServer())
      .get('/v1/integration/sessions/CLASS-1')
      .expect(401);

    redis.eval.mockResolvedValueOnce([0, 1500]);
    const response = await request(app.getHttpServer())
      .get('/v1/integration/sessions/CLASS-1')
      .set('X-Api-Key', apiKey)
      .expect(429);

    expect(response.headers['retry-after']).toBe('2');
    expect(response.body).toMatchObject({
      success: false,
      code: 'INTEGRATION_RATE_LIMITED',
    });
  });

  it('exposes sync, idempotent create, read, records and cancel routes', async () => {
    await request(app.getHttpServer())
      .put('/v1/integration/units')
      .set('X-Api-Key', apiKey)
      .send({
        units: [{ externalCode: 'U1', name: 'University', level: 1 }],
      })
      .expect(200)
      .expect(({ body }) => expect(body.data.created).toBe(1));
    await request(app.getHttpServer())
      .put('/v1/integration/users')
      .set('X-Api-Key', apiKey)
      .send({
        users: [
          {
            code: 'S1',
            fullname: 'Student One',
            role: 'participant',
            unitCode: 'U1',
          },
        ],
      })
      .expect(200);

    const created = await request(app.getHttpServer())
      .post('/v1/integration/sessions')
      .set('X-Api-Key', apiKey)
      .send({
        externalId: 'CLASS-1',
        lecturerCode: 'T1',
        title: 'Systems',
        latitude: 10,
        longitude: 106,
        radius: 30,
        openAt: '2027-01-01T10:00:00.000Z',
        closeAt: '2027-01-01T11:00:00.000Z',
        studentCodes: ['S1'],
      })
      .expect(201);
    expect(created.body.data.externalId).toBe('CLASS-1');

    integrationService.createSession.mockResolvedValueOnce({
      created: false,
      session: created.body.data,
    });
    await request(app.getHttpServer())
      .post('/v1/integration/sessions')
      .set('X-Api-Key', apiKey)
      .send({
        externalId: 'CLASS-1',
        lecturerCode: 'T1',
        title: 'Systems',
        latitude: 10,
        longitude: 106,
        radius: 30,
        openAt: '2027-01-01T10:00:00.000Z',
        closeAt: '2027-01-01T11:00:00.000Z',
        studentCodes: ['S1'],
      })
      .expect(200);

    await request(app.getHttpServer())
      .get('/v1/integration/sessions/CLASS-1')
      .set('X-Api-Key', apiKey)
      .expect(200)
      .expect(({ body }) => expect(body.data.finalized).toBe(false));
    await request(app.getHttpServer())
      .get('/v1/integration/sessions/CLASS-1/records')
      .set('X-Api-Key', apiKey)
      .expect(200)
      .expect(({ body }) => expect(body.data.records).toEqual([]));
    await request(app.getHttpServer())
      .post('/v1/integration/sessions/CLASS-1/cancel')
      .set('X-Api-Key', apiKey)
      .expect(200)
      .expect(({ body }) => expect(body.data.status).toBe('cancelled'));

    expect(integrationService.createSession).toHaveBeenCalledWith(
      { id: client.id },
      expect.objectContaining({ externalId: 'CLASS-1' }),
    );
  });

  it('rejects unknown request properties instead of silently stripping them', async () => {
    integrationService.syncUnits.mockClear();
    const response = await request(app.getHttpServer())
      .put('/v1/integration/units')
      .set('X-Api-Key', apiKey)
      .send({
        unexpected: true,
        units: [{ externalCode: 'U1', name: 'University', level: 1 }],
      })
      .expect(400);

    expect(response.body.success).toBe(false);
    expect(integrationService.syncUnits).not.toHaveBeenCalled();
  });

  it('preserves unknownCodes on 422 integration validation errors', async () => {
    integrationService.createSession.mockRejectedValueOnce(
      new UnprocessableEntityException({
        code: 'INTEGRATION_UNKNOWN_CODES',
        message: 'Unknown student code',
        unknownCodes: ['STUDENT-404'],
      }),
    );
    const response = await request(app.getHttpServer())
      .post('/v1/integration/sessions')
      .set('X-Api-Key', apiKey)
      .send({
        externalId: 'CLASS-404',
        lecturerCode: 'LECTURER',
        title: 'Systems',
        latitude: 10,
        longitude: 106,
        radius: 30,
        openAt: '2027-01-01T10:00:00.000Z',
        closeAt: '2027-01-01T11:00:00.000Z',
        studentCodes: ['STUDENT-404'],
      })
      .expect(422);

    expect(response.body).toMatchObject({
      success: false,
      code: 'INTEGRATION_UNKNOWN_CODES',
      unknownCodes: ['STUDENT-404'],
    });
  });
});
