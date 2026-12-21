import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CourseScopeGuard } from './course-scope.guard';
import { ScopeService } from './scope.service';

@Global()
@Module({
  imports: [PrismaModule],
  providers: [ScopeService, CourseScopeGuard],
  exports: [ScopeService, CourseScopeGuard],
})
export class CourseScopeModule {}
