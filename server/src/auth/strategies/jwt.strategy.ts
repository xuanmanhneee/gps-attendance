import { ConfigService } from '@nestjs/config';
import { AccountService } from '../../account/account.service';
import { setImmediate } from 'node:timers/promises';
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
  private readonly pending = new Set<number>();
  private batch?: Promise<Map<number, AuthenticatedUser>>;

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
      !ROLES.includes(payload.role)
    ) {
      throw new UnauthorizedException();
    }

    // Chỉ gom yêu cầu trong cùng vòng lặp, không giữ quyền sau khi truy vấn.
    this.pending.add(payload.sub);
    this.batch ??= this.loadUsers();
    const user = (await this.batch).get(payload.sub);
    if (!user || user.role !== payload.role) {
      throw new UnauthorizedException();
    }
    return { ...user };
  }

  private async loadUsers() {
    await setImmediate();
    const ids = [...this.pending];
    this.pending.clear();
    this.batch = undefined;
    const users = await this.accounts.findActiveUsers(ids);
    return new Map(users.map((user) => [user.userId, user]));
  }
}
