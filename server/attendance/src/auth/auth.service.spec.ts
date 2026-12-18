import { Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { LoginTicket } from 'google-auth-library';
import * as bcrypt from 'bcryptjs';
import { AuthService } from './auth.service';
import { JsonWebTokenError } from 'jsonwebtoken';
import { AccountService } from '../account/account.service';
import { UsersService } from '../users/users.service';
import { AuthenticatedUser } from './types/authenticated-user.type';
import type { IRefreshSessionRepository } from './refresh-session.repository';
import type { IUnitOfWork } from '../common/unit-of-work/unit-of-work.interface';
import { AuditLogService } from '../common/audit/audit-log.service';

describe('AuthService', () => {
  let authService: AuthService;
  let accountService: jest.Mocked<Partial<AccountService>>;
  let usersService: jest.Mocked<Partial<UsersService>>;
  let jwtService: jest.Mocked<Partial<JwtService>>;
  let configService: jest.Mocked<Partial<ConfigService>>;
  let redisService: {
    setBlacklistToken: jest.Mock;
    isTokenBlacklisted: jest.Mock;
  };
  let refreshSessionRepository: jest.Mocked<IRefreshSessionRepository>;
  let unitOfWork: jest.Mocked<IUnitOfWork>;
  let auditLogService: jest.Mocked<Pick<AuditLogService, 'record'>>;
  let tokenCounter: number;

  const mockUser: AuthenticatedUser = {
    userId: 1,
    username: 'testuser',
    role: 'participant',
  };
  const currentPayload = {
    sub: 1,
    username: 'testuser',
    role: 'participant' as const,
    jti: '00000000-0000-4000-8000-000000000001',
    exp: Math.floor(Date.now() / 1000) + 3600,
  };

  beforeEach(() => {
    tokenCounter = 0;
    accountService = {
      findByUsername: jest.fn(),
      findByUserId: jest.fn().mockResolvedValue({
        id: 10,
        userId: 1,
        username: 'testuser',
        passwordHash: 'hash',
        googleId: null,
        status: 'active',
      }),
    };
    usersService = {
      findById: jest.fn().mockResolvedValue({
        id: 1,
        code: '2312686',
        role: 'participant',
        fullname: 'Nguyen Van A',
      }),
      findByCode: jest.fn().mockResolvedValue(undefined),
      findAllByEmail: jest.fn().mockResolvedValue([]),
      updateProfile: jest
        .fn()
        .mockImplementation(
          async (id: number, data: { emailVerified?: boolean }) => ({
            id,
            code: '2312686',
            role: 'participant',
            fullname: 'Nguyen Van A',
            email: 'student@example.edu',
            emailVerified: data.emailVerified,
          }),
        ),
    };
    jwtService = {
      sign: jest.fn().mockImplementation(() => `mock-token-${++tokenCounter}`),
      verify: jest.fn().mockReturnValue(currentPayload),
      decode: jest.fn().mockReturnValue({
        exp: Math.floor(Date.now() / 1000) + 1209600,
      }),
    };
    configService = {
      getOrThrow: jest.fn().mockImplementation((key: string) => {
        if (key === 'JWT_SECRET') return 'mock-jwt-secret';
        if (key === 'REFRESH_TOKEN_SECRET') return 'mock-refresh-secret';
        return 'mock-secret';
      }),
      get: jest.fn().mockImplementation((key: string) => {
        if (key === 'JWT_ISSUER' || key === 'JWT_AUDIENCE') return undefined;
        if (key === 'GOOGLE_CLIENT_ID') return 'web-client-id';
        if (key === 'GOOGLE_ANDROID_CLIENT_ID') return undefined;
        if (key === 'GOOGLE_IOS_CLIENT_ID') return undefined;
        if (key === 'JWT_EXPIRES_IN') return '15m';
        if (key === 'REFRESH_TOKEN_EXPIRES_IN') return '14d';
        return '14d';
      }),
    };
    redisService = {
      setBlacklistToken: jest.fn().mockResolvedValue(undefined),
      isTokenBlacklisted: jest.fn().mockResolvedValue(false),
    };
    refreshSessionRepository = {
      create: jest.fn().mockResolvedValue(undefined),
      rotate: jest.fn().mockResolvedValue({ status: 'rotated', accountId: 10 }),
      revokeFamilyByTokenHash: jest.fn().mockResolvedValue([]),
      revokeAllByAccountId: jest.fn().mockResolvedValue(undefined),
    };
    unitOfWork = {
      runInTransaction: jest.fn(
        async (work: (ctx: object) => Promise<unknown>) => work({}),
      ) as jest.MockedFunction<IUnitOfWork['runInTransaction']>,
    };
    auditLogService = {
      record: jest.fn().mockResolvedValue(undefined),
    };

    authService = new AuthService(
      accountService as AccountService,
      usersService as UsersService,
      jwtService as JwtService,
      configService as ConfigService,
      redisService as never,
      refreshSessionRepository,
      unitOfWork,
      auditLogService as never,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('validateUser', () => {
    it('returns an authenticated user when credentials are valid', async () => {
      const rawPassword = 'password123';
      const hashedPassword = await bcrypt.hash(rawPassword, 10);
      accountService.findByUsername = jest.fn().mockResolvedValue({
        id: 10,
        userId: 1,
        username: 'testuser',
        passwordHash: hashedPassword,
        status: 'active',
      });

      const result = await authService.validateUser('testuser', rawPassword);
      expect(result).toEqual(mockUser);
    });

    it('authenticates with the user code when it differs from account username', async () => {
      const rawPassword = 'password123';
      const hashedPassword = await bcrypt.hash(rawPassword, 10);
      accountService.findByUsername = jest.fn().mockResolvedValue(undefined);
      usersService.findByCode = jest.fn().mockResolvedValue({
        id: 1,
        code: '2312686',
        role: 'participant',
      });
      accountService.findByUserId = jest.fn().mockResolvedValue({
        id: 10,
        userId: 1,
        username: 'student-account',
        passwordHash: hashedPassword,
        googleId: null,
        status: 'active',
      });

      const result = await authService.validateUser('2312686', rawPassword);

      expect(result).toEqual({
        ...mockUser,
        username: 'student-account',
      });
      expect(usersService.findByCode).toHaveBeenCalledWith('2312686');
    });

    it('authenticates with a unique verified email', async () => {
      const rawPassword = 'password123';
      const hashedPassword = await bcrypt.hash(rawPassword, 10);
      accountService.findByUsername = jest.fn().mockResolvedValue(undefined);
      usersService.findAllByEmail = jest.fn().mockResolvedValue([
        {
          id: 1,
          code: '2312686',
          role: 'participant',
          email: 'student@example.edu',
          emailVerified: true,
        },
      ]);
      accountService.findByUserId = jest.fn().mockResolvedValue({
        id: 10,
        userId: 1,
        username: 'student-account',
        passwordHash: hashedPassword,
        googleId: null,
        status: 'active',
      });

      const result = await authService.validateUser(
        ' STUDENT@example.edu ',
        rawPassword,
      );

      expect(result).toEqual({
        ...mockUser,
        username: 'student-account',
      });
      expect(usersService.findAllByEmail).toHaveBeenCalledWith(
        'STUDENT@example.edu',
      );
    });

    it('does not authenticate with an unverified email', async () => {
      accountService.findByUsername = jest.fn().mockResolvedValue(undefined);
      usersService.findAllByEmail = jest.fn().mockResolvedValue([
        {
          id: 1,
          code: '2312686',
          role: 'participant',
          email: 'student@example.edu',
          emailVerified: false,
        },
      ]);

      await expect(
        authService.validateUser('student@example.edu', 'password'),
      ).rejects.toThrow(UnauthorizedException);
      expect(accountService.findByUserId).not.toHaveBeenCalled();
    });

    it('rejects a username that does not exist', async () => {
      accountService.findByUsername = jest.fn().mockResolvedValue(undefined);
      await expect(
        authService.validateUser('notfound', 'password'),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('rejects an incorrect password', async () => {
      const hashedPassword = await bcrypt.hash('correct_password', 10);
      accountService.findByUsername = jest.fn().mockResolvedValue({
        id: 10,
        userId: 1,
        username: 'testuser',
        passwordHash: hashedPassword,
        status: 'active',
      });
      await expect(
        authService.validateUser('testuser', 'wrong_password'),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('rejects password login when the account has no password hash', async () => {
      accountService.findByUsername = jest.fn().mockResolvedValue({
        id: 10,
        userId: 1,
        username: 'testuser',
        passwordHash: null,
        googleId: 'google-sub',
        status: 'active',
      });

      await expect(
        authService.validateUser('testuser', 'password'),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('loginWithGoogle', () => {
    const verifiedGooglePayload = {
      iss: 'https://accounts.google.com',
      sub: 'google-sub',
      email: 'student@example.edu',
      email_verified: true,
      aud: 'web-client-id',
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
    };
    let linkGoogleIdentity: jest.Mock;
    let findAllByEmail: jest.Mock;
    const mockGoogleVerifier = (
      payload: ConstructorParameters<typeof LoginTicket>[1],
    ) => {
      const verifyIdToken = jest
        .fn()
        .mockResolvedValue(new LoginTicket(undefined, payload));
      Object.defineProperty(authService, 'googleOAuthClient', {
        configurable: true,
        value: { verifyIdToken },
      });
      return verifyIdToken;
    };

    beforeEach(() => {
      accountService.findByGoogleId = jest.fn().mockResolvedValue(undefined);
      linkGoogleIdentity = jest.fn().mockResolvedValue(true);
      accountService.linkGoogleIdentity = linkGoogleIdentity;
      findAllByEmail = jest.fn().mockResolvedValue([
        {
          id: 1,
          code: '2312686',
          role: 'participant',
          fullname: 'Nguyen Van A',
          email: 'student@example.edu',
          emailVerified: false,
        },
      ]);
      usersService.findAllByEmail = findAllByEmail;
    });

    it('links one verified email to its existing account and issues system tokens', async () => {
      const verifyIdToken = mockGoogleVerifier(verifiedGooglePayload);

      const tokens = await authService.loginWithGoogle('id-token', [
        'participant',
      ]);

      expect(verifyIdToken).toHaveBeenCalledWith({
        idToken: 'id-token',
        audience: ['web-client-id'],
      });
      expect(linkGoogleIdentity.mock.calls).toEqual([[1, 'google-sub']]);
      expect(usersService.updateProfile).toHaveBeenCalledWith(1, {
        emailVerified: true,
      });
      expect(tokens.accessToken).toBeDefined();
      expect(tokens.refreshToken).toBeDefined();
      expect(refreshSessionRepository.create.mock.calls).toHaveLength(1);
    });

    it('rejects an email that matches more than one profile without linking', async () => {
      mockGoogleVerifier(verifiedGooglePayload);
      findAllByEmail.mockResolvedValue([
        { id: 1, role: 'participant' },
        { id: 2, role: 'participant' },
      ]);

      await expect(
        authService.loginWithGoogle('id-token', ['participant']),
      ).rejects.toThrow(UnauthorizedException);
      expect(linkGoogleIdentity.mock.calls).toHaveLength(0);
    });

    it('rejects a Google ID token with an unverified email', async () => {
      mockGoogleVerifier({
        ...verifiedGooglePayload,
        email_verified: false,
      });

      await expect(
        authService.loginWithGoogle('id-token', ['participant']),
      ).rejects.toThrow(UnauthorizedException);
      expect(findAllByEmail.mock.calls).toHaveLength(0);
    });

    it('logs a sanitized verification cause without logging the ID token', async () => {
      const idToken = 'header.payload.signature';
      const verifyIdToken = mockGoogleVerifier(verifiedGooglePayload);
      verifyIdToken.mockRejectedValue(
        new Error(`Wrong recipient for ${idToken}`),
      );
      const warning = jest
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => undefined);

      await expect(
        authService.loginWithGoogle(idToken, ['participant']),
      ).rejects.toThrow(UnauthorizedException);

      const warningMessage = String(warning.mock.calls[0]?.[0]);
      expect(warningMessage).toContain('Wrong recipient');
      expect(warningMessage).toContain('[REDACTED_JWT]');
      expect(warningMessage).not.toContain(idToken);
    });
  });

  describe('login', () => {
    it('issues tokens and persists the refresh session with its JTI and family', async () => {
      const tokens = await authService.login(mockUser);

      expect(tokens.accessToken).toBeDefined();
      expect(tokens.refreshToken).toBeDefined();
      expect(refreshSessionRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 10,
          tokenHash: expect.any(String),
          jti: expect.any(String),
          familyId: expect.any(String),
          expiresAt: expect.any(Date),
        }),
        {},
      );
      expect(jwtService.sign).toHaveBeenCalledWith(
        expect.objectContaining({
          sub: mockUser.userId,
          username: mockUser.username,
          role: mockUser.role,
          jti: expect.any(String),
        }),
        expect.objectContaining({
          issuer: 'gps-attendance',
          audience: 'gps-attendance-app',
        }),
      );
    });

    it('does not issue a session when login audit recording fails', async () => {
      auditLogService.record.mockRejectedValue(new Error('audit unavailable'));

      await expect(authService.login(mockUser)).rejects.toThrow(
        'audit unavailable',
      );
      expect(refreshSessionRepository.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('refresh', () => {
    it('rotates a refresh session in a unit-of-work transaction', async () => {
      const tokens = await authService.refresh('valid-refresh-token', [
        'participant',
      ]);

      expect(tokens.refreshToken).toBeDefined();
      expect(unitOfWork.runInTransaction).toHaveBeenCalledTimes(1);
      expect(refreshSessionRepository.rotate).toHaveBeenCalledWith(
        expect.objectContaining({
          currentHash: expect.any(String),
          currentJti: currentPayload.jti,
          nextHash: expect.any(String),
          nextJti: expect.any(String),
          nextExpiresAt: expect.any(Date),
        }),
        {},
      );
      expect(redisService.setBlacklistToken).toHaveBeenCalledWith(
        'valid-refresh-token',
        expect.any(Number),
      );
      expect(redisService.setBlacklistToken).toHaveBeenCalledWith(
        currentPayload.jti,
        expect.any(Number),
        'jti',
      );
    });

    it('revokes and blacklists the whole token family on replay', async () => {
      refreshSessionRepository.rotate.mockResolvedValue({
        status: 'reuse-detected',
        jtis: [currentPayload.jti, '00000000-0000-4000-8000-000000000002'],
      });

      await expect(authService.refresh('replayed-token')).rejects.toThrow(
        UnauthorizedException,
      );
      expect(redisService.setBlacklistToken).toHaveBeenCalledWith(
        currentPayload.jti,
        expect.any(Number),
        'jti',
      );
      expect(redisService.setBlacklistToken).toHaveBeenCalledWith(
        '00000000-0000-4000-8000-000000000002',
        expect.any(Number),
        'jti',
      );
    });

    it('rejects a token that does not match an active refresh session', async () => {
      refreshSessionRepository.rotate.mockResolvedValue({ status: 'invalid' });

      await expect(authService.refresh('unknown-token')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rejects an invalidly signed refresh token', async () => {
      (jwtService.verify as jest.Mock).mockImplementation(() => {
        throw new JsonWebTokenError('invalid token');
      });

      await expect(authService.refresh('invalid-token')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rejects refresh through a role-incompatible endpoint', async () => {
      await expect(
        authService.refresh('participant-token', ['admin', 'organizer']),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('logout', () => {
    it('revokes the refresh family and blacklists access and refresh JTIs', async () => {
      refreshSessionRepository.revokeFamilyByTokenHash.mockResolvedValue([
        currentPayload.jti,
      ]);

      await authService.logout('access-token', 'refresh-token');

      expect(
        refreshSessionRepository.revokeFamilyByTokenHash,
      ).toHaveBeenCalled();
      expect(redisService.setBlacklistToken).toHaveBeenCalledWith(
        'access-token',
        86400,
      );
      expect(redisService.setBlacklistToken).toHaveBeenCalledWith(
        currentPayload.jti,
        expect.any(Number),
        'jti',
      );
      expect(unitOfWork.runInTransaction).toHaveBeenCalled();
    });
  });
});
