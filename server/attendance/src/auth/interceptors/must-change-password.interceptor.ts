import {
  ForbiddenException,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthErrorCode } from '@gps-attendance/shared';
import type { AuthenticatedUser } from '../types/authenticated-user.type';
import { ALLOW_MUST_CHANGE_PASSWORD_KEY } from '../decorators/allow-must-change-password.decorator';

@Injectable()
export class MustChangePasswordInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const user = context.switchToHttp().getRequest<{
      user?: AuthenticatedUser;
    }>().user;
    const allowed = this.reflector.getAllAndOverride<boolean>(
      ALLOW_MUST_CHANGE_PASSWORD_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (user?.mustChangePassword && !allowed) {
      throw new ForbiddenException({
        code: AuthErrorCode.PASSWORD_CHANGE_REQUIRED,
        message: 'Change the temporary password before continuing',
      });
    }

    return next.handle();
  }
}
