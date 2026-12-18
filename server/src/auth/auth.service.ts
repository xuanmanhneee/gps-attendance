import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { track } from '../audit-log/request-activity';
import { AccountService } from '../account/account.service';
import type { AuthenticatedUser } from './types/authenticated-user.type';
import { JwtPayload } from './strategies/jwt.strategy';
import { AuthErrorCode, type LoginResponse } from '@gps-attendance/shared';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'node:crypto';
import { REFRESH_SESSION_REPOSITORY } from './refresh-session.repository.token';
import type { IRefreshSessionRepository } from './refresh-session.repository';
import { UNIT_OF_WORK } from '#common/unit-of-work/unit-of-work.token';
import type { IUnitOfWork } from '#common/unit-of-work/unit-of-work.interface';
import { ConcurrencyGate } from '../common/concurrency/concurrency-gate';
import { LoginAttemptLimiter } from './login-attempt.limiter';

const REFRESH_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

const intFromEnv = (name: string, fallback: number): number => {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};

// bcrypt chạy trên thread pool libuv, dùng chung với DNS/fs. Chỉ cho chạy
// (thread pool - 1) lần băm cùng lúc để luôn còn một thread cho việc mở kết
// nối PostgreSQL mới; phần dư xếp hàng trong bộ nhớ và bị từ chối 503 khi hàng
// vượt BCRYPT_MAX_QUEUE. Xem ConcurrencyGate.
const passwordGate = new ConcurrencyGate(
  intFromEnv(
    'BCRYPT_CONCURRENCY',
    Math.max(1, intFromEnv('UV_THREADPOOL_SIZE', 4) - 1),
  ),
  intFromEnv('BCRYPT_MAX_QUEUE', 500),
);

// Hash giả (cùng cost với AccountService) để username không tồn tại vẫn tốn
// đúng một lần bcrypt.compare — nếu bỏ qua, thời gian phản hồi (~16 ms so với
// ~60 ms) cho phép dò xem username nào có thật.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

type LoginPermission = 'mobile.login' | 'dashboard.login';

@Injectable()
export class AuthService {
  constructor(
    private readonly accountService: AccountService,
    private readonly jwtService: JwtService,
    @Inject(REFRESH_SESSION_REPOSITORY)
    private readonly refreshSessions: IRefreshSessionRepository,
    @Inject(UNIT_OF_WORK)
    private readonly unitOfWork: IUnitOfWork,
    private readonly loginAttempts: LoginAttemptLimiter,
  ) {}

  /**
   * Xác thực username/password và resolve thành
   * identity của user đã được xác thực.
   */
  async validateUser(
    username: string,
    password: string,
  ): Promise<AuthenticatedUser> {
    const account = await passwordGate.run(async () => {
      // Yêu cầu bị từ chối ngay tại hàng đợi chưa thử mật khẩu.
      await this.loginAttempts.beginAttempt(username);
      const candidate = await this.accountService.findByUsername(username);
      track({ userId: candidate?.userId });
      const matches = await bcrypt.compare(
        password,
        candidate?.passwordHash ?? DUMMY_PASSWORD_HASH,
      );
      return matches ? candidate : null;
    });

    if (!account || account.status !== 'active') {
      throw new UnauthorizedException('Sai tài khoản hoặc mật khẩu');
    }

    await this.loginAttempts.recordSuccess(username);
    return { userId: account.userId, username: account.username };
  }

  private createAccessToken(userId: number, sid: string): string {
    const payload: JwtPayload = { sub: userId, sid, ver: 2 };
    return this.jwtService.sign(payload);
  }

  async login(
    user: Pick<AuthenticatedUser, 'userId'>,
    audience: LoginPermission,
  ): Promise<LoginResponse> {
    const account = await this.accountService.findByUserId(user.userId);
    const access = await this.accountService.findAccess(user.userId);
    if (
      !account ||
      account.status !== 'active' ||
      !access?.permissions?.includes(audience)
    ) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_CREDENTIALS,
        message: 'Tài khoản không hoạt động',
      });
    }

    const refreshToken = randomBytes(32).toString('base64url');
    const sid = await this.refreshSessions.create(
      account.id,
      hashRefreshToken(refreshToken),
      new Date(Date.now() + REFRESH_TOKEN_LIFETIME_MS),
      audience,
    );
    return {
      accessToken: this.createAccessToken(user.userId, sid),
      refreshToken,
    };
  }

  /** Thu hồi refresh token; idempotent, token không tồn tại cũng không lỗi. */
  async logout(refreshToken: string): Promise<void> {
    await this.refreshSessions.revoke(hashRefreshToken(refreshToken));
  }

  async refresh(
    refreshToken: string,
    audience: LoginPermission,
  ): Promise<LoginResponse> {
    const nextToken = randomBytes(32).toString('base64url');
    return this.unitOfWork.runInTransaction(async (ctx) => {
      const next = await this.refreshSessions.rotate(
        hashRefreshToken(refreshToken),
        hashRefreshToken(nextToken),
        new Date(Date.now() + REFRESH_TOKEN_LIFETIME_MS),
        audience,
        ctx,
      );
      const account =
        next && (await this.accountService.findById(next.accountId, ctx));
      const user =
        account && (await this.accountService.findAccess(account.userId, ctx));
      if (!next || !user?.permissions?.includes(audience)) {
        throw new UnauthorizedException({
          code: AuthErrorCode.INVALID_TOKEN,
          message: 'Phiên đăng nhập không còn hợp lệ',
        });
      }
      return {
        accessToken: this.createAccessToken(user.userId, next.sid),
        refreshToken: nextToken,
      };
    });
  }
}
