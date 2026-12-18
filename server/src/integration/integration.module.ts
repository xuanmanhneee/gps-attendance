import { AnalyticsModule } from '../analytics/analytics.module';
import { IntegrationAnalyticsService } from './integration-analytics.service';
import { Module } from '@nestjs/common';

import { RecordsModule } from '#records/records.module';
import { CheckInModule } from '#check-in/check-in.module';
import { SessionsModule } from '#sessions/sessions.module';
import { UnitModule } from '#units/units.module';
import { UsersModule } from '#user/users.module';
import { TagModule } from '../tags/tag.module';

import { IntegrationApiKeyGuard } from './integration-api-key.guard';
import { IntegrationController } from './integration.controller';
import { IntegrationMobileController } from './integration-mobile.controller';
import { PrismaIntegrationSessionLinkRepository } from './infra/prisma/prisma-integration-session-link.repository';
import { INTEGRATION_SESSION_LINK_REPOSITORY } from './integration-session-link.token';
import { IntegrationService } from './integration.service';

@Module({
  imports: [
    AnalyticsModule,
    UnitModule,
    UsersModule,
    SessionsModule,
    RecordsModule,
    CheckInModule,
    TagModule,
  ],
  controllers: [IntegrationController, IntegrationMobileController],
  providers: [
    IntegrationAnalyticsService,
    IntegrationService,
    IntegrationApiKeyGuard,
    {
      provide: INTEGRATION_SESSION_LINK_REPOSITORY,
      useClass: PrismaIntegrationSessionLinkRepository,
    },
  ],
})
export class IntegrationModule {}
