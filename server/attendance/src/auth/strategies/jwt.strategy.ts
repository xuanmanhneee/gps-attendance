import { ConfigService } from '@nestjs/config';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthenticatedUser } from '../types/authenticated-user.type';
import { AuthErrorCode, Role } from '@gps-attendance/shared';
import { RedisService } from '../../redis/redis.service';
import { AccountService } from '../../account/account.service';

export interface JwtPayload {
  sub: number;
  username: string;
  role: Role;
  jti?: string;
  iss?: string;
  aud?: string;
  iat?: number;
  mustChangePassword?: boolean;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly redisService: RedisService,
    private readonly accountService: AccountService,
  ) {
    const issuer = configService.get<string>('JWT_ISSUER') ?? 'gps-attendance';
    const audience = configService.get<string>('JWT_AUDIENCE') ?? 'gps-attendance-app';

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
      algorithms: ['HS256'],
      issuer,
      audience,
      passReqToCallback: true,
    });
  }

  async validate(req: any, payload: JwtPayload): Promise<AuthenticatedUser> {
    const rawToken = ExtractJwt.fromAuthHeaderAsBearerToken()(req);
    const blacklistChecks: Array<{
      token: string;
      namespace: 'token' | 'jti';
    }> = [];
    if (rawToken) blacklistChecks.push({ token: rawToken, namespace: 'token' });
    if (payload.jti) blacklistChecks.push({ token: payload.jti, namespace: 'jti' });
    const blacklistResults =
      await this.redisService.areTokensBlacklisted(blacklistChecks);

    if (rawToken && blacklistResults[0]) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_TOKEN,
        message: 'Token has been revoked',
      });
    }

    const jtiResultIndex = rawToken ? 1 : 0;
    if (payload.jti && blacklistResults[jtiResultIndex]) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_TOKEN,
        message: 'Session token has been revoked',
      });
    }

    const account = await this.accountService.findByUserId(payload.sub);
    if (!account || account.status !== 'active') {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_TOKEN,
        message: 'Account is disabled or locked',
      });
    }

    return {
      userId: payload.sub,
      username: payload.username,
      role: payload.role,
      mustChangePassword: account.mustChangePassword,
    };
  }
}

