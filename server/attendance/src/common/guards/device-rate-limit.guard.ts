import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user.type';
import { RateLimitService } from '../rate-limit/rate-limit.service';

type DeviceRateLimitRequestBody = {
  device?: { deviceId?: string };
  deviceId?: string;
};

type DeviceRateLimitRequest = {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  routeOptions?: { url?: string };
  body?: DeviceRateLimitRequestBody;
  user?: AuthenticatedUser;
};

@Injectable()
export class DeviceRateLimitGuard implements CanActivate {
  constructor(private readonly rateLimitService: RateLimitService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      process.env.NODE_ENV === 'test' &&
      process.env.LOAD_TEST_MODE === 'true'
    ) {
      return true;
    }

    const req = context.switchToHttp().getRequest<DeviceRateLimitRequest>();
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      (Array.isArray(forwarded) ? forwarded[0] : forwarded)
        ?.split(',')[0]
        ?.trim() ??
      req.ip ??
      'unknown';
    const deviceHeader = req.headers['x-device-id'];
    const deviceId =
      (Array.isArray(deviceHeader) ? deviceHeader[0] : deviceHeader) ??
      req.body?.device?.deviceId ??
      req.body?.deviceId ??
      'anonymous-device';

    const userId = req.user?.userId;
    const routeScope = req.routeOptions?.url
      ? `:${req.routeOptions.url}`
      : '';
    const limits = userId
      ? await this.rateLimitService.allowRequests([
          {
            key: `user:${userId}${routeScope}`,
            limit: 5,
            ttlSeconds: 60,
          },
          {
            key: `device:${userId}:${String(deviceId)}${routeScope}`,
            limit: 5,
            ttlSeconds: 60,
          },
        ])
      : await this.rateLimitService.allowRequests([
          { key: `ip:${clientIp}`, limit: 60, ttlSeconds: 60 },
          {
            key: `device:${String(deviceId)}`,
            limit: 30,
            ttlSeconds: 60,
          },
        ]);

    if (limits.some((limit) => !limit.allowed)) {
      throw new HttpException(
        {
          code: 'RATE_LIMIT_EXCEEDED',
          message: userId
            ? 'Quá nhiều request từ tài khoản hoặc thiết bị này, vui lòng chờ một lúc rồi thử lại.'
            : 'Quá nhiều request từ IP hoặc thiết bị này, vui lòng chờ một lúc rồi thử lại.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }
}
