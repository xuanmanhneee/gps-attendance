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
  username?: string;
  email?: string;
};

const LOGIN_ACCOUNT_IP_LIMIT = 10;
const LOGIN_ACCOUNT_IP_TTL_SECONDS = 60;
// Ngưỡng IP cao hơn cho mạng Wi-Fi NAT dùng chung (phòng học / hội trường); chống brute-force dựa vào account+IP và device.
const LOGIN_NAT_IP_MIN_LIMIT = 600;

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
    const clientIp = req.ip ?? 'unknown';
    const deviceHeader = req.headers['x-device-id'];
    const deviceId =
      (Array.isArray(deviceHeader) ? deviceHeader[0] : deviceHeader) ??
      req.body?.device?.deviceId ??
      req.body?.deviceId ??
      'anonymous-device';

    const userId = req.user?.userId;
    const rawIdentifier = req.body?.username ?? req.body?.email;
    const loginIdentifier =
      !userId && typeof rawIdentifier === 'string'
        ? rawIdentifier.trim().toLowerCase().slice(0, 128)
        : '';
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
      : loginIdentifier
        ? await this.rateLimitService.allowRequests([
            {
              key: `login:account_ip:${loginIdentifier}:${clientIp}`,
              limit: LOGIN_ACCOUNT_IP_LIMIT,
              ttlSeconds: LOGIN_ACCOUNT_IP_TTL_SECONDS,
            },
            {
              key: `device:${String(deviceId)}`,
              ...policy.rateLimits.unauthenticated.device,
            },
            {
              key: `ip:${clientIp}`,
              limit: Math.max(
                policy.rateLimits.unauthenticated.ip.limit,
                LOGIN_NAT_IP_MIN_LIMIT,
              ),
              ttlSeconds: policy.rateLimits.unauthenticated.ip.ttlSeconds,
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
