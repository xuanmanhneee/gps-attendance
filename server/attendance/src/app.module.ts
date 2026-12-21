import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { ConfigModule } from '@nestjs/config';
import { UsersModule } from './users/users.module';
import { GeoModule } from './geo/geo.module';
import { AttendanceSessionsModule } from './attendance-sessions/attendance-sessions.module';
import { AttendanceValidationModule } from './attendance-validation/attendance-validation.module';
import { AttendanceCheckInModule } from './attendance-check-in/attendance-check-in.module';
import { LoggingModule } from './common/logging/logging.module';
import { DatabaseModule } from './common/database/database.module';
import { HealthModule } from './health/health.module';
import { HttpLoggingInterceptor } from './common/interceptors/http-logging.interceptor';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { TagModule } from './tags/tag.module';
import { AllExceptionsFilter } from './common/filters/all-exception.filter';
import { UnitOfWorkModule } from './common/unit-of-work/unit-of-work.module';
import { UnitModule } from './units/units.module';
import { LocationRegistryModule } from './location-registry/location-registry.module';
import { DeviceTrustModule } from './device-trust/device-trust.module';
import { JobSchedulerModule } from './job-scheduler/job-scheduler.module';
import { IntegrationModule } from './integration/integration.module';
import { PolicyModule } from './common/policy/policy.module';
import { PolicyLoaderService } from './common/policy/policy-loader.service';
import { MustChangePasswordInterceptor } from './auth/interceptors/must-change-password.interceptor';
import { CourseScopeModule } from './course-scope/course-scope.module';

const loadTestMode =
  process.env.NODE_ENV === 'test' && process.env.LOAD_TEST_MODE === 'true';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    PolicyModule,
    ThrottlerModule.forRootAsync({
      imports: [PolicyModule],
      inject: [PolicyLoaderService],
      useFactory: (policyLoaderService: PolicyLoaderService) => ({
        // Giữ giới hạn test riêng; production lấy giới hạn chung từ policy.
        throttlers: [
          {
            limit: loadTestMode
              ? 100000
              : policyLoaderService.policy.rateLimits.global.limit,
            ttl: policyLoaderService.policy.rateLimits.global.ttlSeconds * 1000,
          },
        ],
      }),
    }),
    DatabaseModule,
    PrismaModule,
    RedisModule,
    JobSchedulerModule,
    IntegrationModule,
    TagModule,
    UnitOfWorkModule,
    UnitModule,
    AuthModule,
    CourseScopeModule,
    UsersModule,
    AttendanceSessionsModule,
    LocationRegistryModule,
    DeviceTrustModule,
    GeoModule,
    AttendanceValidationModule,
    AttendanceCheckInModule,
    LoggingModule,
    HealthModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_INTERCEPTOR, useClass: HttpLoggingInterceptor },
    { provide: APP_INTERCEPTOR, useClass: MustChangePasswordInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
