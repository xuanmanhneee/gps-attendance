// tag.module.ts
import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { TagService } from './tag.service';
import { TAG_REPOSITORY } from './tag.repository.token';
import { PrismaTagRepository } from './infra/prisma-tag.repository';
import { TagController } from './tag.controller';

@Module({
  imports: [PrismaModule],
  controllers: [TagController],
  providers: [
    TagService,
    {
      provide: TAG_REPOSITORY,
      useClass: PrismaTagRepository,
    },
  ],
  exports: [TagService, TAG_REPOSITORY],
})
export class TagModule {}
