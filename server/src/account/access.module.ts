import { Module } from '@nestjs/common';
import { AccessController } from './access.controller';
import { ACCESS_REPOSITORY } from './access.repository';
import { PrismaAccessRepository } from './prisma-access.repository';
@Module({
  controllers: [AccessController],
  providers: [{ provide: ACCESS_REPOSITORY, useClass: PrismaAccessRepository }],
  exports: [],
})
export class AccessModule {}
