import { IntegrationModule } from './integration/integration.module';
import { runtimeSource } from './prisma/runtime-source';
import { AccessModule } from './account/access.module';
import { AuthModule } from './auth/auth.module';
import { PermissionsModule } from './permissions/permissions.module';
import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ConfigModule } from '@nestjs/config';
import { UsersModule } from './users/users.module';
import { GeoModule } from './geo/geo.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { SessionsModule } from './sessions/sessions.module';
import { CheckInValidationModule } from './check-in-validation/check-in-validation.module';
import { CheckInModule } from './check-in/check-in.module';
import { LoggingModule } from './common/logging/logging.module';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { TagModule } from './tags/tag.module';
import { APP_FILTER } from '@nestjs/core';
import { AllExceptionsFilter } from './common/filters/all-exception.filter';
import { UnitOfWorkModule } from '#common/unit-of-work/unit-of-work.module';
import { UnitModule } from '#units/units.module';
import { AuditLogModule } from './audit-log/audit-log.module';
import { HealthModule } from './health/health.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    PermissionsModule,
    ...(runtimeSource() === 1 ? [AuthModule, AccessModule] : []),
    IntegrationModule,
    UsersModule,
    SessionsModule,
    AnalyticsModule,
    GeoModule,
    CheckInValidationModule,
    CheckInModule,
    LoggingModule,
    PrismaModule,
    RedisModule,
    TagModule,
    UnitOfWorkModule,
    UnitModule,
    AuditLogModule,
    HealthModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
