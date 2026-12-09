import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import type { SignOptions } from 'jsonwebtoken';
import { ConfigService } from '@nestjs/config';
import { AdminAuthController } from './controllers/admin-auth.controller';
import { UserAuthController } from './controllers/user-auth.controller';
import { PasswordResetController } from './controllers/password-reset.controller';
import { AuthService } from './auth.service';
import { PasswordResetService } from './password-reset.service';
import { UsersModule } from '../users/users.module';
import { AccountModule } from '../account/account.module';
import { JwtStrategy } from './strategies/jwt.strategy';
import { LocalStrategy } from './strategies/local.strategy';
import { AuditLogService } from '../common/audit/audit-log.service';
import { DeviceRateLimitGuard } from '../common/guards/device-rate-limit.guard';
import { RateLimitService } from '../common/rate-limit/rate-limit.service';
import { PrismaModule } from '../prisma/prisma.module';
import { UnitOfWorkModule } from '../common/unit-of-work/unit-of-work.module';
import { REFRESH_SESSION_REPOSITORY } from './refresh-session.repository.token';
import { PrismaRefreshSessionRepository } from './infra/prisma/prisma-refresh-session.repository';

@Module({
  imports: [
    UsersModule,
    AccountModule,
    PrismaModule,
    UnitOfWorkModule,

    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret: configService.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          expiresIn: (configService.get<string>('EXPIRES_IN') ??
            '1h') as SignOptions['expiresIn'],
        },
      }),
    }),
  ],

  controllers: [
    AdminAuthController,
    UserAuthController,
    PasswordResetController,
  ],
  providers: [
    AuthService,
    PasswordResetService,
    JwtStrategy,
    LocalStrategy,
    AuditLogService,
    DeviceRateLimitGuard,
    RateLimitService,
    {
      provide: REFRESH_SESSION_REPOSITORY,
      useClass: PrismaRefreshSessionRepository,
    },
  ],
  exports: [AuthService, JwtModule],
})
export class AuthModule {}
