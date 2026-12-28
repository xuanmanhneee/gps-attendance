import * as bcrypt from 'bcryptjs';
import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import type { SignOptions } from 'jsonwebtoken';
import { JsonWebTokenError } from 'jsonwebtoken';
import { createHash, randomUUID } from 'node:crypto';
import { gaxios, OAuth2Client, type TokenPayload } from 'google-auth-library';
import { AccountService } from '../account/account.service';
import { UsersService } from '../users/users.service';
import { RedisService } from '../redis/redis.service';
import type { AuthenticatedUser } from './types/authenticated-user.type';
import { JwtPayload } from './strategies/jwt.strategy';
import { AuthErrorCode, LoginResponse } from '@gps-attendance/shared';
import { AuditLogService } from '../common/audit/audit-log.service';
import { REFRESH_SESSION_REPOSITORY } from './refresh-session.repository.token';
import type { IRefreshSessionRepository } from './refresh-session.repository';
import { UNIT_OF_WORK } from '../common/unit-of-work/unit-of-work.token';
import type { IUnitOfWork } from '../common/unit-of-work/unit-of-work.interface';

interface IssuedTokens {
  response: LoginResponse;
  refreshJti: string;
  familyId: string;
  refreshExpiresAt: Date;
}

@Injectable()
export class AuthService {
  private readonly googleOAuthClient = new OAuth2Client();
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly accountService: AccountService,
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly redisService: RedisService,
    @Inject(REFRESH_SESSION_REPOSITORY)
    private readonly refreshSessionRepository: IRefreshSessionRepository,
    @Inject(UNIT_OF_WORK)
    private readonly unitOfWork: IUnitOfWork,
    private readonly auditLogService: AuditLogService,
  ) {}

  /**
   * Xác thực username/password và resolve thành
   * identity của user đã được xác thực.
   */
  async validateUser(
    username: string,
    password: string,
  ): Promise<AuthenticatedUser> {
    const identifier = username.trim();
    let account = await this.accountService.findByUsername(identifier);

    if (!account) {
      const userByCode = await this.usersService.findByCode(identifier);
      if (userByCode) {
        account = await this.accountService.findByUserId(userByCode.id);
      }
    }

    if (!account) {
      const usersByEmail = await this.usersService.findAllByEmail(identifier);
      if (
        usersByEmail.length === 1 &&
        usersByEmail[0]?.emailVerified === true
      ) {
        account = await this.accountService.findByUserId(usersByEmail[0].id);
      }
    }

    if (!account) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_CREDENTIALS,
        message: 'Invalid credentials',
      });
    }

    if (account.status !== 'active') {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_CREDENTIALS,
        message: 'Account is disabled or locked',
      });
    }

    const isPasswordValid = account.passwordHash
      ? await bcrypt.compare(password, account.passwordHash)
      : false;

    if (!isPasswordValid) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_CREDENTIALS,
        message: 'Invalid credentials',
      });
    }

    const user = await this.usersService.findById(account.userId);

    if (!user) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_CREDENTIALS,
        message: 'Invalid credentials',
      });
    }

    return {
      userId: user.id,
      username: account.username,
      role: user.role,
      mustChangePassword: account.mustChangePassword,
    };
  }

  async loginWithGoogle(
    idToken: string,
    allowedRoles: AuthenticatedUser['role'][],
  ): Promise<LoginResponse> {
    const audience = [
      this.configService.get<string>('GOOGLE_CLIENT_ID'),
      this.configService.get<string>('GOOGLE_ANDROID_CLIENT_ID'),
      this.configService.get<string>('GOOGLE_IOS_CLIENT_ID'),
    ].filter((clientId): clientId is string => Boolean(clientId?.trim()));

    if (audience.length === 0) {
      throw new ServiceUnavailableException({
        code: AuthErrorCode.GOOGLE_AUTH_UNAVAILABLE,
        message: 'Google authentication is not configured',
      });
    }

    let payload: TokenPayload | undefined;
    try {
      const ticket = await this.googleOAuthClient.verifyIdToken({
        idToken,
        audience,
      });
      payload = ticket.getPayload();
    } catch (error) {
      this.logGoogleVerificationFailure(error);
      if (error instanceof gaxios.GaxiosError) {
        throw new ServiceUnavailableException({
          code: AuthErrorCode.GOOGLE_AUTH_UNAVAILABLE,
          message: 'Google token verification is temporarily unavailable',
        });
      }

      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_CREDENTIALS,
        message: 'Invalid Google ID token',
      });
    }

    const email = payload?.email?.trim().toLowerCase();
    if (!payload?.sub || !email || payload.email_verified !== true) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_CREDENTIALS,
        message: 'Google account must provide a verified email address',
      });
    }

    const linkedAccount = await this.accountService.findByGoogleId(payload.sub);
    let account = linkedAccount;
    let user = linkedAccount
      ? await this.usersService.findById(linkedAccount.userId)
      : undefined;

    if (!linkedAccount) {
      const matchingUsers = await this.usersService.findAllByEmail(email);
      if (matchingUsers.length !== 1) {
        throw new UnauthorizedException({
          code: AuthErrorCode.ACCOUNT_NOT_LINKED,
          message: 'No unique account is registered for this Google email',
        });
      }

      user = matchingUsers[0];
      if (!allowedRoles.includes(user.role)) {
        throw new UnauthorizedException({
          code: AuthErrorCode.ROLE_NOT_ALLOWED,
          message: 'Account is not allowed to use this login endpoint',
        });
      }

      account = await this.accountService.findByUserId(user.id);
      if (
        !account ||
        account.status !== 'active' ||
        !(await this.accountService.linkGoogleIdentity(user.id, payload.sub))
      ) {
        throw new UnauthorizedException({
          code: AuthErrorCode.ACCOUNT_NOT_LINKED,
          message: 'Google identity could not be linked to this account',
        });
      }
    }

    if (
      !account ||
      account.status !== 'active' ||
      !user ||
      !allowedRoles.includes(user.role)
    ) {
      throw new UnauthorizedException({
        code: AuthErrorCode.ROLE_NOT_ALLOWED,
        message: 'Account is unavailable for this login endpoint',
      });
    }

    if (account.mustChangePassword) {
      throw new UnauthorizedException({
        code: AuthErrorCode.PASSWORD_CHANGE_REQUIRED,
        message: 'Sign in with the temporary password before using Google login',
      });
    }

    if (
      user.email?.trim().toLowerCase() === email &&
      user.emailVerified !== true
    ) {
      const verifiedUser = await this.usersService.updateProfile(user.id, {
        emailVerified: true,
      });
      if (!verifiedUser) {
        throw new UnauthorizedException({
          code: AuthErrorCode.ACCOUNT_NOT_LINKED,
          message: 'Google account could not verify the registered email',
        });
      }
      user = verifiedUser;
    }

    return this.login({
      userId: user.id,
      username: account.username,
      role: user.role,
      mustChangePassword: account.mustChangePassword,
    });
  }

  private logGoogleVerificationFailure(error: unknown): void {
    const errorName = error instanceof Error ? error.name : 'UnknownError';
    const message =
      error instanceof Error
        ? error.message.replace(
            /\b[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
            '[REDACTED_JWT]',
          )
        : 'A non-Error value was thrown during verification';
    this.logger.warn(
      `Google ID token verification failed (${errorName}): ${message.slice(0, 500)}`,
    );
  }

  /**
   * Cấp token và lưu refresh session ban đầu.
   */
  async login(user: AuthenticatedUser): Promise<LoginResponse> {
    const account = await this.accountService.findByUserId(user.userId);
    if (!account || account.status !== 'active') {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_CREDENTIALS,
        message: 'Account is unavailable',
      });
    }

    const issued = this.issueTokens(user);
    await this.unitOfWork.runInTransaction(async (ctx) => {
      await this.refreshSessionRepository.create(
        {
          accountId: account.id,
          tokenHash: this.hashToken(issued.response.refreshToken),
          jti: issued.refreshJti,
          familyId: issued.familyId,
          expiresAt: issued.refreshExpiresAt,
        },
        ctx,
      );
      await this.auditLogService.record(
        {
          actorUserId: user.userId,
          action: 'USER_LOGIN',
          entityType: 'auth',
          entityId: String(user.userId),
          metadata: {
            username: user.username,
            role: user.role,
          },
        },
        ctx,
      );
    });

    return issued.response;
  }

  async refresh(
    refreshToken: string,
    allowedRoles?: AuthenticatedUser['role'][],
  ): Promise<LoginResponse> {
    const issuer = this.issuer();
    const audience = this.audience();
    let payload: JwtPayload & { exp?: number };
    try {
      payload = this.jwtService.verify<JwtPayload & { exp?: number }>(
        refreshToken,
        {
          secret: this.configService.getOrThrow<string>('REFRESH_TOKEN_SECRET'),
          algorithms: ['HS256'],
          issuer,
          audience,
        },
      );
    } catch (error) {
      if (error instanceof JsonWebTokenError) {
        throw this.invalidToken('Invalid refresh token');
      }
      throw error;
    }

    if (!payload.jti || !payload.sub || !payload.username || !payload.role) {
      throw this.invalidToken('Refresh token is missing required claims');
    }

    const account = await this.accountService.findByUserId(payload.sub);
    const user = await this.usersService.findById(payload.sub);
    if (
      !account ||
      account.status !== 'active' ||
      !user ||
      (allowedRoles && !allowedRoles.includes(user.role))
    ) {
      throw this.invalidToken('Account is unavailable for this auth endpoint');
    }

    const identity: AuthenticatedUser = {
      userId: user.id,
      username: account.username,
      role: user.role,
      mustChangePassword: account.mustChangePassword,
    };
    const issued = this.issueTokens(identity);
    const result = await this.unitOfWork.runInTransaction(async (ctx) => {
      const rotation = await this.refreshSessionRepository.rotate(
        {
          currentHash: this.hashToken(refreshToken),
          currentJti: payload.jti!,
          nextHash: this.hashToken(issued.response.refreshToken),
          nextJti: issued.refreshJti,
          nextExpiresAt: issued.refreshExpiresAt,
        },

        ctx,
      );
      if (
        rotation.status === 'rotated' ||
        rotation.status === 'reuse-detected'
      ) {
        await this.auditLogService.record(
          {
            actorUserId: identity.userId,
            action:
              rotation.status === 'rotated'
                ? 'USER_REFRESH_TOKEN'
                : 'REFRESH_TOKEN_REUSE_DETECTED',
            entityType: 'auth',
            entityId: String(identity.userId),
            metadata: {
              username: identity.username,
              role: identity.role,
            },
          },
          ctx,
        );
      }
      return rotation;
    });

    if (result.status === 'reuse-detected') {
      await this.blacklistJtis(result.jtis, issued.refreshExpiresAt);
      throw this.invalidToken('Refresh token reuse detected');
    }
    if (result.status !== 'rotated' || result.accountId !== account.id) {
      throw this.invalidToken('Refresh session is invalid or expired');
    }

    await this.redisService.setBlacklistToken(
      refreshToken,
      this.tokenTtl(payload.exp, 1209600),
    );
    await this.redisService.setBlacklistToken(
      payload.jti,
      this.tokenTtl(payload.exp, 1209600),
      'jti',
    );
    return issued.response;
  }

  async changePassword(
    user: AuthenticatedUser,
    currentPassword: string,
    newPassword: string,
  ): Promise<{ mustChangePassword: false }> {
    const account = await this.accountService.findByUserId(user.userId);
    if (
      !account ||
      account.status !== 'active' ||
      !account.passwordHash ||
      !(await bcrypt.compare(currentPassword, account.passwordHash))
    ) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_CREDENTIALS,
        message: 'Current password is incorrect',
      });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.unitOfWork.runInTransaction(async (ctx) => {
      const updated = await this.accountService.updatePassword(
        account.id,
        passwordHash,
        false,
        ctx,
      );
      if (!updated) {
        throw this.invalidToken('Account is unavailable');
      }

      await this.auditLogService.record(
        {
          actorUserId: user.userId,
          action: 'ACCOUNT_PASSWORD_CHANGED',
          entityType: 'Account',
          entityId: String(account.id),
        },
        ctx,
      );
    });

    return { mustChangePassword: false };
  }

  async logout(accessToken?: string, refreshToken?: string): Promise<void> {
    let accessPayload: (JwtPayload & { exp?: number }) | null = null;
    let refreshPayload: (JwtPayload & { exp?: number }) | null = null;
    let familyJtis: string[] = [];

    if (accessToken) {
      accessPayload = this.verifyForLogout(
        accessToken,
        this.configService.getOrThrow<string>('JWT_SECRET'),
      );
    }

    if (refreshToken) {
      refreshPayload = this.verifyForLogout(
        refreshToken,
        this.configService.getOrThrow<string>('REFRESH_TOKEN_SECRET'),
      );
    }

    const actorUserId = accessPayload?.sub ?? refreshPayload?.sub;
    if (accessToken || refreshToken) {
      familyJtis = await this.unitOfWork.runInTransaction(async (ctx) => {
        const revokedJtis = refreshToken
          ? await this.refreshSessionRepository.revokeFamilyByTokenHash(
              this.hashToken(refreshToken),
              ctx,
            )
          : [];
        await this.auditLogService.record(
          {
            ...(actorUserId ? { actorUserId } : {}),
            action: 'USER_LOGOUT',
            entityType: 'auth',
            metadata: {
              hasAccessToken: Boolean(accessToken),
              hasRefreshToken: Boolean(refreshToken),
            },
          },
          ctx,
        );
        return revokedJtis;
      });
    }

    if (accessToken) {
      await this.redisService.setBlacklistToken(accessToken, 86400);
    }
    if (accessPayload?.jti) {
      await this.redisService.setBlacklistToken(
        accessPayload.jti,
        this.tokenTtl(accessPayload.exp, 86400),
        'jti',
      );
    }
    if (refreshToken) {
      await this.redisService.setBlacklistToken(refreshToken, 1209600);
    }
    if (refreshPayload?.jti) {
      await this.redisService.setBlacklistToken(
        refreshPayload.jti,
        this.tokenTtl(refreshPayload.exp, 1209600),
        'jti',
      );
    }
    await this.blacklistJtis(familyJtis, refreshPayload?.exp);
  }

  async isTokenBlacklisted(token: string): Promise<boolean> {
    return this.redisService.isTokenBlacklisted(token);
  }

  private issueTokens(user: AuthenticatedUser): IssuedTokens {
    const accessTokenPayload: JwtPayload = {
      sub: user.userId,
      username: user.username,
      role: user.role,
      jti: randomUUID(),
      iat: Math.floor(Date.now() / 1000),
      mustChangePassword: user.mustChangePassword ?? false,
    };
    const refreshJti = randomUUID();
    const refreshTokenPayload: JwtPayload = {
      ...accessTokenPayload,
      jti: refreshJti,
    };
    const accessTokenOptions = {
      secret: this.configService.getOrThrow<string>('JWT_SECRET'),
      algorithm: 'HS256',
      expiresIn: (this.configService.get<string>('EXPIRES_IN') ??
        this.configService.get<string>('JWT_EXPIRES_IN') ??
        '15m') as SignOptions['expiresIn'],
      issuer: this.issuer(),
      audience: this.audience(),
    } as SignOptions & { secret: string };
    const refreshTokenOptions = {
      secret: this.configService.getOrThrow<string>('REFRESH_TOKEN_SECRET'),
      algorithm: 'HS256',
      expiresIn: (this.configService.get<string>('REFRESH_TOKEN_EXPIRES_IN') ??
        '14d') as SignOptions['expiresIn'],
      issuer: this.issuer(),
      audience: this.audience(),
    } as SignOptions & { secret: string };
    const refreshToken = this.jwtService.sign(
      refreshTokenPayload,
      refreshTokenOptions,
    );
    const decoded = this.jwtService.decode(refreshToken);
    if (
      !decoded ||
      typeof decoded === 'string' ||
      typeof decoded.exp !== 'number'
    ) {
      throw new Error('Signed refresh token is missing an expiration claim');
    }

    return {
      response: {
        accessToken: this.jwtService.sign(
          accessTokenPayload,
          accessTokenOptions,
        ),
        refreshToken,
        mustChangePassword: user.mustChangePassword ?? false,
      },
      refreshJti,
      familyId: randomUUID(),
      refreshExpiresAt: new Date(decoded.exp * 1000),
    };
  }

  private verifyForLogout(
    token: string,
    secret: string,
  ): (JwtPayload & { exp?: number }) | null {
    try {
      return this.jwtService.verify<JwtPayload & { exp?: number }>(token, {
        secret,
        algorithms: ['HS256'],
        issuer: this.issuer(),
        audience: this.audience(),
        ignoreExpiration: true,
      });
    } catch (error) {
      if (error instanceof JsonWebTokenError) return null;
      throw error;
    }
  }

  private async blacklistJtis(
    jtis: string[],
    fallbackExpiresAt?: Date | number,
  ): Promise<void> {
    const fallbackExp =
      fallbackExpiresAt instanceof Date
        ? Math.floor(fallbackExpiresAt.getTime() / 1000)
        : fallbackExpiresAt;
    await Promise.all(
      jtis.map((jti) =>
        this.redisService.setBlacklistToken(
          jti,
          this.tokenTtl(fallbackExp, 1209600),
          'jti',
        ),
      ),
    );
  }

  private tokenTtl(exp?: number, fallbackSeconds = 86400): number {
    return typeof exp === 'number'
      ? Math.max(1, exp - Math.floor(Date.now() / 1000))
      : fallbackSeconds;
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private issuer(): string {
    return this.configService.get<string>('JWT_ISSUER') ?? 'gps-attendance';
  }

  private audience(): string {
    return (
      this.configService.get<string>('JWT_AUDIENCE') ?? 'gps-attendance-app'
    );
  }

  private invalidToken(message: string): UnauthorizedException {
    return new UnauthorizedException({
      code: AuthErrorCode.INVALID_TOKEN,
      message,
    });
  }
}
