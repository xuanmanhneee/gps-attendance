import { ConfigService } from '@nestjs/config';
import { AccountService } from '../../account/account.service';
import { setImmediate } from 'node:timers/promises';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthenticatedUser } from '../types/authenticated-user.type';
import { isUUID } from 'class-validator';

export interface JwtPayload {
  sub: number;
  ver: 2;
  sid: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  private readonly pending = new Set<string>();
  private batch?: Promise<Map<string, AuthenticatedUser>>;

  constructor(
    configService: ConfigService,
    private readonly accounts: AccountService,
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
      payload.sub > 2_147_483_647 ||
      payload.ver !== 2 ||
      !isUUID(payload.sid, '4') ||
      Object.keys(payload).some(
        (key) => !['sub', 'ver', 'sid', 'iat', 'exp'].includes(key),
      )
    ) {
      throw new UnauthorizedException();
    }

    // Chỉ gom yêu cầu trong cùng vòng lặp, không giữ quyền sau khi truy vấn.
    this.pending.add(payload.sid);
    this.batch ??= this.loadUsers();
    const user = (await this.batch).get(payload.sid);
    if (!user || user.userId !== payload.sub) {
      throw new UnauthorizedException();
    }
    return { ...user };
  }

  private async loadUsers() {
    await setImmediate();
    const sessions = [...this.pending];
    this.pending.clear();
    this.batch = undefined;
    const users = await this.accounts.findActiveUsers(sessions);
    return new Map(users.map(({ sid, ...user }) => [sid, user]));
  }
}
