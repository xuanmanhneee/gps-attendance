import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import type { ParamsDictionary } from 'express-serve-static-core';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user.type';
import { RateLimitService } from '../rate-limit/rate-limit.service';

type DeviceRateLimitRequestBody = {
  device?: { deviceId?: string };
  deviceId?: string;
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

    const req = context.switchToHttp().getRequest<
      Request<ParamsDictionary, unknown, DeviceRateLimitRequestBody> & {
        user?: AuthenticatedUser;
      }
    >();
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
    const limits = userId
      ? await this.rateLimitService.allowRequests([
          { key: `user:${userId}`, limit: 5, ttlSeconds: 60 },
          {
            key: `device:${userId}:${String(deviceId)}`,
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
