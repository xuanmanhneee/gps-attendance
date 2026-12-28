import { createServer } from 'node:http';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import {
  FastifyAdapter,
  NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/filters/api-exception.filter';
import { WinstonJsonLogger } from './common/logging/winston-logger.service';
import { registerRequestIdHook } from './common/middleware/request-id.hook';
import { getAppRole } from './app-role';
import { assertLoadTestModeAllowed } from './load-test-mode.guard';
import { assertExpoGoDemoAttestationBypassAllowed } from './expo-go-demo-attestation.guard';
import { MonitoringService } from './health/monitoring.service';
import { getProductionSecurityConfig } from './production-security-config';

function printBanner(url: string, docsUrl: string) {
  const lines = [
    `🚀  Server is running (Ctrl + C to stop)`,
    ``,
    `   Local:   ${url}`,
    `   Docs :   ${docsUrl}`,
    `   Env  :   ${process.env.NODE_ENV ?? 'development'}`,
  ];

  const width = Math.max(...lines.map((l) => l.length)) + 4;
  const top = `╭${'─'.repeat(width)}╮`;
  const bottom = `╰${'─'.repeat(width)}╯`;

  const cyan = (s: string) => `\x1b[36m${s}\x1b[0m`;
  const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;

  console.log(cyan(top));
  for (const line of lines) {
    const padded = line.padEnd(width - 2);
    console.log(cyan('│') + '  ' + bold(padded) + cyan('│'));
  }
  console.log(cyan(bottom));
}

async function bootstrap() {
  assertLoadTestModeAllowed();
  assertExpoGoDemoAttestationBypassAllowed();
  const securityConfig = getProductionSecurityConfig();
  const appRole = getAppRole();
  const logger = new WinstonJsonLogger('Nest');
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({
      bodyLimit: 1_048_576,
      skipMiddie: true,
      ajv: { customOptions: { coerceTypes: false } },
      trustProxy:
        securityConfig.trustedProxyCidrs.length > 0
          ? securityConfig.trustedProxyCidrs
          : false,
    }),
    { logger },
  );
  registerRequestIdHook(app);

  // Gắn HTTP security headers cơ bản cho mọi phản hồi API (không cần phụ thuộc middleware ngoài).
  const isProduction = process.env.NODE_ENV === 'production';
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onSend', async (_request, reply, payload) => {
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('X-Frame-Options', 'DENY');
      reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
      reply.header('X-DNS-Prefetch-Control', 'off');
      reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
      if (isProduction) {
        reply.header(
          'Strict-Transport-Security',
          'max-age=31536000; includeSubDomains',
        );
      }
      return payload;
    });

  if (process.env.LOAD_TEST_MODE === 'true') {
    let databaseName = '';
    try {
      databaseName = new URL(process.env.DATABASE_URL ?? '').pathname.replace(
        /^\/+|\/+$/g,
        '',
      );
    } catch {
      databaseName = '';
    }

    if (
      process.env.NODE_ENV !== 'test' ||
      databaseName !== 'gps_attendance_loadtest'
    ) {
      throw new Error(
        'LOAD_TEST_MODE requires NODE_ENV=test and the gps_attendance_loadtest database',
      );
    }
  }

  app.useGlobalFilters(new ApiExceptionFilter());

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin || securityConfig.allowedCorsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Api-Key',
      'X-CSRF-Token',
      'ngrok-skip-browser-warning',
      'X-Requested-With',
      'Accept',
      'Idempotency-Key',
    ],
    exposedHeaders: ['Content-Length', 'Content-Type', 'Retry-After'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );

  const swaggerEnabled =
    !isProduction || process.env.ENABLE_SWAGGER === 'true';
  if (swaggerEnabled) {
    const config = new DocumentBuilder()
      .setTitle('Attendance API')
      .setDescription('API cho hệ thống điểm danh')
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api-docs', app, document);
  }

  const port = process.env.PORT ?? 3000;
  const backlog = Number(process.env.HTTP_BACKLOG ?? 4096);
  if (!Number.isSafeInteger(backlog) || backlog < 1) {
    throw new Error('HTTP_BACKLOG must be a positive integer');
  }
  if (appRole === 'worker') {
    await app.init();
    const metricsPort = Number(process.env.METRICS_PORT ?? 3001);
    if (
      !Number.isSafeInteger(metricsPort) ||
      metricsPort < 1 ||
      metricsPort > 65535
    ) {
      throw new Error('METRICS_PORT must be a valid TCP port');
    }

    const monitoringService = app.get(MonitoringService);
    const metricsServer = createServer((request, response) => {
      if (request.method !== 'GET' || request.url !== '/metrics') {
        response.writeHead(404).end();
        return;
      }

      void monitoringService.getMetricsText().then(
        (metrics) => {
          response.writeHead(200, {
            'Content-Type': 'text/plain; version=0.0.4; charset=utf-8',
          });
          response.end(metrics);
        },
        (error: unknown) => {
          const message =
            error instanceof Error ? error.message : String(error);
          const trace = error instanceof Error ? error.stack : undefined;
          logger.error(`Unable to serve worker metrics: ${message}`, trace);
          response.writeHead(500).end();
        },
      );
    });

    await new Promise<void>((resolve, reject) => {
      metricsServer.once('error', reject);
      metricsServer.listen(metricsPort, '0.0.0.0', resolve);
    });
    return;
  }
  await app.listen({ port: Number(port), host: '0.0.0.0', backlog });

  const url = await app.getUrl();
  printBanner(url, swaggerEnabled ? `${url}/api-docs` : 'disabled (production)');
}
bootstrap();
