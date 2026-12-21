import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CourseScopeErrorCode } from '@gps-attendance/shared';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import {
  COURSE_SCOPE_TARGET,
  type CourseScopeTarget,
} from './course-scope.decorator';
import { ScopeService } from './scope.service';

interface ScopeRequest {
  params?: Record<string, string | undefined>;
  body?: Record<string, unknown>;
  user?: AuthenticatedUser;
}

@Injectable()
export class CourseScopeGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly scopeService: ScopeService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const target = this.reflector.getAllAndOverride<CourseScopeTarget>(
      COURSE_SCOPE_TARGET,
      [context.getHandler(), context.getClass()],
    );
    if (!target) return true;

    const request = context.switchToHttp().getRequest<ScopeRequest>();
    const user = request.user;
    if (!user || user.role === 'admin' || user.role !== 'organizer') {
      return true;
    }

    const value =
      request.params?.[target.source] ??
      request.body?.[target.source];
    if (value === undefined || value === null || value === '') {
      if (target.optional) return true;
      throw new BadRequestException({
        code: CourseScopeErrorCode.IDENTIFIER_REQUIRED,
        message: 'A scope identifier is required',
      });
    }
    if (typeof value !== 'string' && typeof value !== 'number') {
      throw new BadRequestException({
        code: CourseScopeErrorCode.IDENTIFIER_INVALID,
        message: 'The scope identifier is invalid',
      });
    }

    if (target.kind === 'section') {
      await this.scopeService.assertCanManageSection(user, value);
    } else if (target.kind === 'session') {
      await this.scopeService.assertCanManageSession(user, value);
    } else {
      await this.scopeService.assertCanManageAttendanceRecord(user, value);
    }
    return true;
  }
}
