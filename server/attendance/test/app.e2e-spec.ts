/// <reference types="jest" />

import { Test, TestingModule } from '@nestjs/testing';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import { AppModule } from './../src/app.module';
import { registerRequestIdHook } from '../src/common/middleware/request-id.hook';

describe('AppController (e2e)', () => {
  let app: NestFastifyApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter({ bodyLimit: 1_048_576, skipMiddie: true }),
    );
    registerRequestIdHook(app);
    const config = new DocumentBuilder()
      .setTitle('Attendance API')
      .setDescription('API cho hệ thống điểm danh')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup(
      'api-docs',
      app,
      SwaggerModule.createDocument(app, config),
      { ui: false },
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('GPS Attendance API is running');
  });

  it('adds request IDs using the Fastify lifecycle hook', async () => {
    await request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('X-Request-ID', /^[0-9a-f-]{36}$/i);
  });

  it('serves the OpenAPI document through Fastify', async () => {
    await request(app.getHttpServer())
      .get('/api-docs-json')
      .expect(200)
      .expect((response) => {
        expect(response.body.openapi).toBe('3.0.0');
        expect(response.body.info.title).toBe('Attendance API');
      });
  });

  afterEach(async () => {
    await app.close();
  });
});
