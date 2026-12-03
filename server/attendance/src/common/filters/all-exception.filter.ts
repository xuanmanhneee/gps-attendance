import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Inject,
} from '@nestjs/common';
import { FastifyHttpReply, FastifyHttpRequest } from '../http/fastify-http.types';
import {
  CommonErrorCode,
  ApiErrorCode,
  ApiErrorResponse,
} from '@gps-attendance/shared';
import { ILogger } from '../logging/logger.interface';
import { ILoggerFactory } from '../logging/logger.factory';
import { LOGGER_FACTORY } from '../logging/logger.token';
import { isFastifyValidationError } from '../http/fastify-validation-error';

interface ErrorPayload {
  code?: ApiErrorCode;
  message?: string | string[];
  unknownCodes?: unknown;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger: ILogger;

  constructor(@Inject(LOGGER_FACTORY) loggerFactory: ILoggerFactory) {
    this.logger = loggerFactory.create(AllExceptionsFilter.name);
  }

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<FastifyHttpReply>();
    const req = ctx.getRequest<FastifyHttpRequest>();
    const requestInfo = `${req.method} ${req.url}`;

    if (isFastifyValidationError(exception)) {
      this.logger.warn(`[400] ${requestInfo} - ${exception.message}`);
      return res.code(HttpStatus.BAD_REQUEST).send({
        success: false,
        code: CommonErrorCode.VALIDATION_ERROR,
        message: exception.message,
      } satisfies ApiErrorResponse);
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const raw = exception.getResponse();

      const payload: ErrorPayload =
        typeof raw === 'object' && raw !== null
          ? (raw as ErrorPayload)
          : { message: raw as string };

      if (status >= 500) {
        this.logger.error(
          `[${status}] ${requestInfo} - ${exception.message}`,
          exception.stack,
        );
      } else {
        this.logger.warn(`[${status}] ${requestInfo} - ${exception.message}`);
      }

      const message = Array.isArray(payload.message)
        ? payload.message.join(', ')
        : typeof payload.message === 'string'
        ? payload.message
        : exception.message;
      const unknownCodes = Array.isArray(payload.unknownCodes)
        ? payload.unknownCodes.filter(
            (value): value is string => typeof value === 'string',
          )
        : undefined;

      return res.code(status).send({
        success: false,
        code: payload.code ?? this.defaultCodeFor(status),
        message,
        ...(unknownCodes && { unknownCodes }),
      } satisfies ApiErrorResponse);
    }

    this.logger.error(
      `[500] ${requestInfo} - ${(exception as Error)?.message ?? 'Unknown error'}`,
      (exception as Error)?.stack,
    );

    return res.code(HttpStatus.INTERNAL_SERVER_ERROR).send({
      success: false,
      code: CommonErrorCode.UNKNOWN_ERROR,
      message: 'Đã có lỗi xảy ra, vui lòng thử lại sau',
    } satisfies ApiErrorResponse);
  }

  private defaultCodeFor(status: number): CommonErrorCode {
    const map: Record<number, CommonErrorCode> = {
      400: CommonErrorCode.VALIDATION_ERROR,
      401: CommonErrorCode.UNAUTHORIZED,
      403: CommonErrorCode.FORBIDDEN,
      404: CommonErrorCode.NOT_FOUND,
      409: CommonErrorCode.CONFLICT,
      429: CommonErrorCode.TOO_MANY_REQUESTS,
    };
    return map[status] ?? CommonErrorCode.UNKNOWN_ERROR;
  }
}