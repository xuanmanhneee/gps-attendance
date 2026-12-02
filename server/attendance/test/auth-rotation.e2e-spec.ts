import { ValidationPipe } from '@nestjs/common';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { createHash, randomUUID } from 'node:crypto';
import { AccountService } from '../src/account/account.service';
import { UsersService } from '../src/users/users.service';
import { RedisService } from '../src/redis/redis.service';
import { AuditLogService } from '../src/common/audit/audit-log.service';
import { UNIT_OF_WORK } from '../src/common/unit-of-work/unit-of-work.token';
import { REFRESH_SESSION_REPOSITORY } from '../src/auth/refresh-session.repository.token';
import type {
  IRefreshSessionRepository,
  RefreshRotationResult,
} from '../src/auth/refresh-session.repository';
import { AuthService } from '../src/auth/auth.service';
import { UserAuthController } from '../src/auth/controllers/user-auth.controller';
import { AdminAuthController } from '../src/auth/controllers/admin-auth.controller';
import { LocalAuthGuard } from '../src/auth/guards/local-auth.guard';
import { DeviceRateLimitGuard } from '../src/common/guards/device-rate-limit.guard';
import { RateLimitService } from '../src/common/rate-limit/rate-limit.service';
import type { ITransactionContext } from '../src/common/unit-of-work/unit-of-work.interface';

interface StoredRefreshSession {
  id: string;
  accountId: number;
  tokenHash: string;
  jti: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedBySessionId: string | null;
}

describe('Auth token rotation (e2e)', () => {
  let app: NestFastifyApplication | undefined;
  let jwtService: JwtService;
  let redis: Map<string, number>;
  let sessions: StoredRefreshSession[];
  let refreshRepository: IRefreshSessionRepository;

  const hashToken = (token: string) =>
    createHash('sha256').update(token).digest('hex');
  const redisKey = (namespace: string, value: string) =>
    `bl:${namespace}:${value}`;

  beforeEach(async () => {
    redis = new Map();
    sessions = [];
    refreshRepository = {
      create: async (input) => {
        sessions.push({
          id: randomUUID(),
          ...input,
          revokedAt: null,
          replacedBySessionId: null,
        });
      },
      rotate: async (input): Promise<RefreshRotationResult> => {
        const current = sessions.find(
          (session) => session.tokenHash === input.currentHash,
        );
        if (!current || current.jti !== input.currentJti) {
          return { status: 'invalid' };
        }
        if (current.revokedAt) {
          const family = sessions.filter(
            (session) => session.familyId === current.familyId,
          );
          family.forEach((session) => {
            session.revokedAt ??= new Date();
          });
          return {
            status: 'reuse-detected',
            jtis: family.map((session) => session.jti),
          };
        }
        if (current.expiresAt <= new Date()) return { status: 'invalid' };

        current.revokedAt = new Date();
        const replacement: StoredRefreshSession = {
          id: randomUUID(),
          accountId: current.accountId,
          tokenHash: input.nextHash,
          jti: input.nextJti,
          familyId: current.familyId,
          expiresAt: input.nextExpiresAt,
          revokedAt: null,
          replacedBySessionId: null,
        };
        current.replacedBySessionId = replacement.id;
        sessions.push(replacement);
        return { status: 'rotated', accountId: current.accountId };
      },
      revokeFamilyByTokenHash: async (tokenHash) => {
        const current = sessions.find((session) => session.tokenHash === tokenHash);
        if (!current) return [];
        const family = sessions.filter(
          (session) => session.familyId === current.familyId,
        );
        family.forEach((session) => {
          session.revokedAt ??= new Date();
        });
        return family.map((session) => session.jti);
      },
    };

    const configService = {
      get: (key: string) => {
        if (key === 'JWT_ISSUER') return 'gps-attendance';
        if (key === 'JWT_AUDIENCE') return 'gps-attendance-app';
        if (key === 'JWT_EXPIRES_IN') return '15m';
        if (key === 'REFRESH_TOKEN_EXPIRES_IN') return '14d';
        return undefined;
      },
      getOrThrow: (key: string) => {
        if (key === 'JWT_SECRET') return 'integration-access-secret';
        if (key === 'REFRESH_TOKEN_SECRET') return 'integration-refresh-secret';
        throw new Error(`Unknown configuration key: ${key}`);
      },
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [JwtModule.register({})],
      controllers: [UserAuthController, AdminAuthController],
      providers: [
        AuthService,
        LocalAuthGuard,
        DeviceRateLimitGuard,
        {
          provide: RateLimitService,
          useValue: { allowRequests: jest.fn().mockResolvedValue([{ allowed: true }]) },
        },
        { provide: ConfigService, useValue: configService },
        {
          provide: AccountService,
          useValue: {
            findByUsername: jest.fn(),
            findByUserId: jest.fn().mockResolvedValue({
              id: 10,
              userId: 1,
              username: 'testuser',
              passwordHash: 'unused',
              status: 'active',
            }),
          },
        },
        {
          provide: UsersService,
          useValue: {
            findById: jest.fn().mockResolvedValue({
              id: 1,
              code: 'TEST-1',
              fullname: 'Test User',
              role: 'participant',
            }),
          },
        },
        {
          provide: RedisService,
          useValue: {
            setBlacklistToken: jest.fn(
              async (
                value: string,
                ttl: number,
                namespace = 'token',
              ) => redis.set(redisKey(namespace, value), Date.now() + ttl * 1000),
            ),
            isTokenBlacklisted: jest.fn(
              async (value: string, namespace = 'token') =>
                (redis.get(redisKey(namespace, value)) ?? 0) > Date.now(),
            ),
            areTokensBlacklisted: jest.fn(
              async (
                tokens: Array<{ token: string; namespace: 'token' | 'jti' }>,
              ) =>
                tokens.map(
                  ({ token, namespace }) =>
                    (redis.get(redisKey(namespace, token)) ?? 0) > Date.now(),
                ),
            ),
          },
        },
        { provide: AuditLogService, useValue: { record: jest.fn() } },
        {
          provide: UNIT_OF_WORK,
          useValue: {
            runInTransaction: <T>(
              work: (ctx: ITransactionContext) => Promise<T>,
            ) => work({}),
          },
        },
        { provide: REFRESH_SESSION_REPOSITORY, useValue: refreshRepository },
      ],
    })
      .overrideGuard(LocalAuthGuard)
      .useValue({
        canActivate: (context: Parameters<LocalAuthGuard['canActivate']>[0]) => {
          const req = context.switchToHttp().getRequest();
          req.user = {
            userId: 1,
            username: 'testuser',
            role: req.url.startsWith('/v0/admin/auth')
              ? 'admin'
              : 'participant',
          };
          return true;
        },
      })
      .overrideGuard(DeviceRateLimitGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter({ bodyLimit: 1_048_576, skipMiddie: true }),
    );
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        transformOptions: { enableImplicitConversion: false },
      }),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    jwtService = app.get(JwtService);
  });

  afterEach(async () => {
    await app?.close();
  });

  it('rotates once, detects replay, and revokes every refresh in the family', async () => {
    const login = await request(app!.getHttpServer())
      .post('/v0/user/auth/login')
      .send({ username: 'testuser', password: 'password' })
      .expect(200);
    const originalRefresh = login.body.data.refreshToken as string;

    const rotation = await request(app!.getHttpServer())
      .post('/v0/user/auth/refresh')
      .send({ refreshToken: originalRefresh })
      .expect(201);
    const replacementRefresh = rotation.body.data.refreshToken as string;
    expect(replacementRefresh).not.toBe(originalRefresh);
    expect(sessions).toHaveLength(2);
    expect(sessions[0].replacedBySessionId).toBe(sessions[1].id);

    await request(app!.getHttpServer())
      .post('/v0/user/auth/refresh')
      .send({ refreshToken: originalRefresh })
      .expect(401);
    expect(sessions.every((session) => session.revokedAt !== null)).toBe(true);

    await request(app!.getHttpServer())
      .post('/v0/user/auth/refresh')
      .send({ refreshToken: replacementRefresh })
      .expect(401);
  });

  it('logout revokes the refresh family and blacklists the current access JTI', async () => {
    const login = await request(app!.getHttpServer())
      .post('/v0/user/auth/login')
      .send({ username: 'testuser', password: 'password' })
      .expect(200);
    const accessToken = login.body.data.accessToken as string;
    const refreshToken = login.body.data.refreshToken as string;
    const accessPayload = jwtService.decode(accessToken) as { jti: string };
    const refreshPayload = jwtService.decode(refreshToken) as { jti: string };

    await request(app!.getHttpServer())
      .post('/v0/user/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ refreshToken })
      .expect(200);

    expect(redis.has(redisKey('jti', accessPayload.jti))).toBe(true);
    expect(redis.has(redisKey('jti', refreshPayload.jti))).toBe(true);
    await request(app!.getHttpServer())
      .post('/v0/user/auth/refresh')
      .send({ refreshToken })
      .expect(401);
  });
});
