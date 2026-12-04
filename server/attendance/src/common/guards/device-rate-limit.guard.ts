import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user.type';
import { RateLimitService } from '../rate-limit/rate-limit.service';
import {
  DEFAULT_ATTENDANCE_POLICY,
  PolicyLoaderService,
} from '../policy/policy-loader.service';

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
  constructor(
    private readonly rateLimitService: RateLimitService,
    private readonly policyLoaderService?: PolicyLoaderService,
  ) {}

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
    const policy =
      this.policyLoaderService?.policy ?? DEFAULT_ATTENDANCE_POLICY;
    const routeScope = req.routeOptions?.url ? `:${req.routeOptions.url}` : '';
    const limits = userId
      ? await this.rateLimitService.allowRequests([
          {
            key: `user:${userId}${routeScope}`,
            ...policy.rateLimits.authenticated.account,
          },
          {
            key: `device:${userId}:${String(deviceId)}${routeScope}`,
            ...policy.rateLimits.authenticated.device,
          },
        ])
      : await this.rateLimitService.allowRequests([
          {
            key: `ip:${clientIp}`,
            ...policy.rateLimits.unauthenticated.ip,
          },
          {
            key: `device:${String(deviceId)}`,
            ...policy.rateLimits.unauthenticated.device,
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
