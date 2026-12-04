import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { AttendanceCheckInErrorCode } from '@gps-attendance/shared';
import { FastifyHttpReply } from '../http/fastify-http.types';
import { HealthService } from '../../health/health.service';

@Injectable()
export class BackpressureGuard implements CanActivate {
  constructor(private readonly healthService: HealthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const queueState =
      await this.healthService.getAttemptQueueBackpressureState();
    if (!queueState.overloaded) {
      return true;
    }

    const response = context.switchToHttp().getResponse<FastifyHttpReply>();
    response.header('Retry-After', '5');
    throw new HttpException(
      {
        code: AttendanceCheckInErrorCode.SYSTEM_OVERLOADED,
        message:
          'Hệ thống đang quá tải lượt ghi nhận điểm danh. Vui lòng thử lại sau.',
      },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
