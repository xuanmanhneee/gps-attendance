import { Module } from '@nestjs/common';
import { AttendanceRecordModule } from '../attendance-record/attendance-record.module';
import { AttendanceSessionsModule } from '../attendance-sessions/attendance-sessions.module';
import { PrismaModule } from '../prisma/prisma.module';
import { RedisModule } from '../redis/redis.module';
import { IntegrationApiKeyGuard } from './integration-api-key.guard';
import { IntegrationController } from './integration.controller';
import { INTEGRATION_REPOSITORY } from './integration.token';
import { IntegrationService } from './integration.service';
import { PrismaIntegrationRepository } from './infra/prisma/prisma-integration.repository';
import { WebhookOutboxWorker } from './webhook-outbox.worker';

@Module({
  imports: [
    PrismaModule,
    RedisModule,
    AttendanceRecordModule,
    AttendanceSessionsModule,
  ],
  controllers: [IntegrationController],
  providers: [
    IntegrationService,
    IntegrationApiKeyGuard,
    WebhookOutboxWorker,
    {
      provide: INTEGRATION_REPOSITORY,
      useClass: PrismaIntegrationRepository,
    },
  ],
})
export class IntegrationModule {}
