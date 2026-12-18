import {
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

import { AuthErrorCode, CommonErrorCode } from '@gps-attendance/shared';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<TUser = any>(
    err: any,
    user: TUser,
    info: any,
    context: ExecutionContext,
    status?: any,
  ): TUser {
    if (info?.name === 'TokenExpiredError') {
      throw new UnauthorizedException({
        code: AuthErrorCode.TOKEN_EXPIRED,
        message: 'Access token đã hết hạn',
      });
    }

    if (err && !(err instanceof UnauthorizedException)) {
      throw new ServiceUnavailableException(
        {
          code: CommonErrorCode.SERVICE_UNAVAILABLE,
          message: 'Tạm thời không thể xác thực, vui lòng thử lại sau',
        },
        { cause: err },
      );
    }
    if (err || !user) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_TOKEN,
        message: 'Access token không hợp lệ',
      });
    }
    return user;
  }
}
