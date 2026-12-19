import { Module } from '@nestjs/common';
import { SessionsModule } from '../sessions/sessions.module';
import { AnalyticsModule } from '../analytics/analytics.module';
import { CheckInModule } from '../check-in/check-in.module';
import { IntegrationController } from './integration.controller';
import { IntegrationService } from './integration.service';
import { INTEGRATION_REPOSITORY } from './integration.repository';
import { PrismaIntegrationRepository } from './prisma-integration.repository';
@Module({
  imports: [SessionsModule, AnalyticsModule, CheckInModule],
  controllers: [IntegrationController],
  providers: [
    IntegrationService,
    { provide: INTEGRATION_REPOSITORY, useClass: PrismaIntegrationRepository },
  ],
  exports: [],
})
export class IntegrationModule {}
