import { IntegrationAccess } from '../integration/access';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { PermissionsController } from './permissions.controller';
import { CheckInLoadGuard } from '../check-in/check-in-load.guard';
import { PermissionGuard, PermissionContext } from './permission.guard';

import { PERMISSION_REPOSITORY } from './permission.repository';
import { PrismaPermissionRepository } from './prisma-permission.repository';

@Module({
  controllers: [PermissionsController],
  providers: [
    IntegrationAccess,
    JwtAuthGuard,
    CheckInLoadGuard,
    { provide: PERMISSION_REPOSITORY, useClass: PrismaPermissionRepository },
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_INTERCEPTOR, useClass: PermissionContext },
  ],
  exports: [PERMISSION_REPOSITORY],
})
export class PermissionsModule {}
