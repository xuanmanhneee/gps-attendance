import type { ILmsRepository, LmsUser } from "../database/lms.repository.ts";
import { verifyPassword } from "./password.ts";

export class AuthService {
  private readonly sessions = new Map<
    string,
    { user: LmsUser; expires: number; refresh?: string; refreshUntil?: number }
  >();
  private readonly refresh = new Map<string, string>();

  constructor(private readonly repository: ILmsRepository) {}

  async login(
    username: string,
    password: string,
  ): Promise<{ token: string; user: LmsUser } | null> {
    const user = await this.validateCredentials(username, password);
    if (!user || !["admin", "lecturer"].includes(user.role)) return null;
    const token = crypto.randomUUID();
    this.sessions.set(token, { user, expires: Date.now() + 8 * 3600000 });
    return { token, user };
  }

  async loginStudent(
    username: string,
    password: string,
  ): Promise<{ accessToken: string; refreshToken: string } | null> {
    const user = await this.validateCredentials(username, password);
    return user?.role === "student" ? this.issueMobileSession(user) : null;
  }

  refreshStudent(
    refreshToken: string,
  ): { accessToken: string; refreshToken: string } | null {
    const token = this.refresh.get(refreshToken);
    if (!token) return null;
    const session = this.sessions.get(token);
    this.remove(token);
    if (!session?.refreshUntil || session.refreshUntil <= Date.now()) {
      return null;
    }
    const user = this.current(session.user);
    return user?.role === "student" ? this.issueMobileSession(user) : null;
  }

  private current(user: LmsUser) {
    const fresh = this.repository.findUser(user.code);
    return fresh?.role === user.role && this.repository.accountState(user.code)
      ? fresh
      : null;
  }
  private lookup(request: Request, mobile: boolean) {
    const token = this.bearerToken(request);
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session || !!session.refresh !== mobile) return null;
    if (session.expires <= Date.now()) {
      if (!session.refreshUntil || session.refreshUntil <= Date.now()) {
        this.remove(token);
      }
      return null;
    }
    const user = this.current(session.user);
    if (!user) this.remove(token);
    return user;
  }
  authenticate(request: Request) {
    return this.lookup(request, false);
  }
  authenticateStudent(request: Request) {
    return this.lookup(request, true);
  }
  private remove(token: string) {
    const session = this.sessions.get(token);
    if (session?.refresh) this.refresh.delete(session.refresh);
    this.sessions.delete(token);
  }
  revoke(code: string) {
    for (const [token, session] of this.sessions) {
      if (session.user.code === code) this.remove(token);
    }
  }
  logout(request: Request) {
    const token = this.bearerToken(request);
    if (token) this.remove(token);
  }
  logoutStudent(request: Request) {
    this.logout(request);
  }

  private async validateCredentials(
    username: string,
    password: string,
  ): Promise<LmsUser | null> {
    if (typeof username !== "string" || typeof password !== "string") {
      return null;
    }
    const account = this.repository.findAccount(username.trim().toLowerCase());
    if (!account || !await verifyPassword(password, account.passwordHash)) {
      return null;
    }
    if (
      !this.repository.accountState(account.userCode) ||
      this.repository.findAccount(account.username)?.passwordHash !==
        account.passwordHash
    ) return null;
    return this.repository.findUser(account.userCode);
  }

  private issueMobileSession(
    user: LmsUser,
  ): { accessToken: string; refreshToken: string } {
    const accessToken = crypto.randomUUID();
    const refreshToken = crypto.randomUUID();
    this.sessions.set(accessToken, {
      user,
      refresh: refreshToken,
      expires: Date.now() + 3600000,
      refreshUntil: Date.now() + 7 * 86400000,
    });
    this.refresh.set(refreshToken, accessToken);
    return { accessToken, refreshToken };
  }

  private bearerToken(request: Request): string | null {
    return request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
      null;
  }
}
