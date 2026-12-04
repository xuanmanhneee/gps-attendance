import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  Optional,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { WinstonJsonLogger } from '../logging/winston-logger.service';
import { RequestWithId } from '../middleware/request-id.hook';
import { FastifyHttpReply } from '../http/fastify-http.types';
import { MonitoringService } from '../../health/monitoring.service';

type RequestWithLogging = RequestWithId & {
  method: string;
  url: string;
  ip: string;
  headers: Record<string, string | string[] | undefined>;
  routeOptions?: { url?: string };
};

@Injectable()
export class HttpLoggingInterceptor implements NestInterceptor {
  private readonly logger = new WinstonJsonLogger('HTTP');

  constructor(
    @Optional() private readonly monitoringService?: MonitoringService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const httpContext = context.switchToHttp();
    const req = httpContext.getRequest<RequestWithLogging>();
    const res = httpContext.getResponse<FastifyHttpReply>();

    const handlerStartedAtNs = process.hrtime.bigint();
    const requestStartedAtNs = req.requestStartedAtNs ?? handlerStartedAtNs;
    const preHandlerDurationMs =
      Number(handlerStartedAtNs - requestStartedAtNs) / 1_000_000;
    const startTime = Date.now();
    const { method, url, ip, headers } = req;
    const route = req.routeOptions?.url ?? 'unmatched';
    const userAgent = headers['user-agent'] || 'unknown';
    const requestId = req.requestId || 'unknown';
    const setLoadTestTimingHeaders = (durationMs: number) => {
      if (
        process.env.NODE_ENV !== 'test' ||
        process.env.LOAD_TEST_MODE !== 'true'
      ) {
        return;
      }

      const requestDurationMs =
        Number(process.hrtime.bigint() - requestStartedAtNs) / 1_000_000;
      res.header(
        'X-Server-Pre-Handler-Duration-Ms',
        preHandlerDurationMs.toFixed(3),
      );
      res.header('X-Server-Handler-Duration-Ms', durationMs.toFixed(3));
      res.header('X-Server-Request-Duration-Ms', requestDurationMs.toFixed(3));
    };
    const recordRequestDuration = (statusCode: number) => {
      this.monitoringService?.recordHttpRequestDuration(
        method,
        route,
        statusCode,
        Number(process.hrtime.bigint() - requestStartedAtNs) / 1_000_000_000,
      );
    };

    // Log request start
    this.logger.log(
      JSON.stringify({
        type: 'HTTP_REQUEST_START',
        requestId,
        method,
        url,
        ip,
        userAgent,
      }),
    );

    return next.handle().pipe(
      tap({
        next: () => {
          const durationMs = Date.now() - startTime;
          setLoadTestTimingHeaders(durationMs);
          recordRequestDuration(res.statusCode);
          this.logger.log(
            JSON.stringify({
              type: 'HTTP_REQUEST_COMPLETED',
              requestId,
              method,
              url,
              statusCode: res.statusCode,
              durationMs,
            }),
          );
        },
        error: (err) => {
          const durationMs = Date.now() - startTime;
          const status = err.status || res.statusCode || 500;
          setLoadTestTimingHeaders(durationMs);
          recordRequestDuration(status);
          this.logger.error(
            JSON.stringify({
              type: 'HTTP_REQUEST_FAILED',
              requestId,
              method,
              url,
              statusCode: status,
              durationMs,
              errorMessage: err.message,
            }),
            err.stack,
          );
        },
      }),
    );
  }
}
