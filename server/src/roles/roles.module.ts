import { Module } from '@nestjs/common';
import { RolesController } from './roles.controller';
import { ROLE_REPOSITORY } from './role.repository';
import { PrismaRoleRepository } from './prisma-role.repository';
@Module({
  controllers: [RolesController],
  providers: [{ provide: ROLE_REPOSITORY, useClass: PrismaRoleRepository }],
  exports: [],
})
export class RolesModule {}
