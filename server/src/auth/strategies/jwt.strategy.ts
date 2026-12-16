import { ConfigService } from '@nestjs/config';
import { AccountService } from '../../account/account.service';
import { UsersService } from '../../users/users.service';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthenticatedUser } from '../types/authenticated-user.type';
import { Role, ROLES } from '@gps-attendance/shared';

export interface JwtPayload {
  sub: number;
  username: string;
  role: Role;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly accounts: AccountService,
    private readonly users: UsersService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    if (
      !Number.isSafeInteger(payload.sub) ||
      payload.sub < 1 ||
      !ROLES.includes(payload.role)
    ) {
      throw new UnauthorizedException();
    }

    const [account, user] = await Promise.all([
      this.accounts.findByUserId(payload.sub),
      this.users.findById(payload.sub),
    ]);
    if (account?.status !== 'active' || user?.role !== payload.role) {
      throw new UnauthorizedException();
    }
    return {
      userId: payload.sub,
      username: account.username,
      role: payload.role,
    };
  }
}
