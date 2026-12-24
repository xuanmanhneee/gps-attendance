import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { createHmac } from 'node:crypto';
import type { Account } from '../account/account.model';
import { AccountService } from '../account/account.service';
import type {
  ITransactionContext,
  IUnitOfWork,
} from '../common/unit-of-work/unit-of-work.interface';
import type { AuditLogService } from '../common/audit/audit-log.service';
import { RedisService } from '../redis/redis.service';
import { EmailSenderService } from '../users/email-sender.service';
import type { User } from '../users/user.model';
import { UsersService } from '../users/users.service';
import type { IRefreshSessionRepository } from './refresh-session.repository';
import { PasswordResetService } from './password-reset.service';

const verificationSecret = 'test-password-reset-secret-has-at-least-32-chars';
const email = 'verified@example.com';
const currentUser: User = {
  id: 21,
  code: 'U021',
  role: 'participant',
  unitId: null,
  fullname: 'Test User',
  email,
  emailVerified: true,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
};
const currentAccount: Account = {
  id: 31,
  userId: currentUser.id,
  username: 'test-user',
  passwordHash: 'old-password-hash',
  googleId: null,
  status: 'active',
  mustChangePassword: false,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
};

describe('PasswordResetService', () => {
  let service: PasswordResetService;
  let values: Map<string, string>;
  let redisService: {
    get: jest.Mock;
    set: jest.Mock;
    eval: jest.Mock;
    del: jest.Mock;
  };
  let usersService: jest.Mocked<
    Pick<UsersService, 'findAllByEmail' | 'findById'>
  >;
  let accountService: jest.Mocked<
    Pick<AccountService, 'findByUserId' | 'findById' | 'updatePasswordHash'>
  >;
  let emailSender: jest.Mocked<
    Pick<EmailSenderService, 'assertAvailable' | 'sendPasswordResetCode'>
  >;
  let refreshSessionRepository: jest.Mocked<
    Pick<IRefreshSessionRepository, 'revokeAllByAccountId'>
  >;
  let auditLogService: jest.Mocked<Pick<AuditLogService, 'record'>>;
  let transactionContext: ITransactionContext;
  let runInTransaction: jest.Mock;

  beforeEach(() => {
    values = new Map();
    redisService = {
      get: jest.fn((key: string) => values.get(key) ?? null),
      set: jest.fn(
        (key: string, value: string, options?: { ifNotExists?: boolean }) => {
          if (options?.ifNotExists && values.has(key)) return null;
          values.set(key, value);
          return 'OK';
        },
      ),
      eval: jest.fn((script: string, keys: string[], args: string[]) => {
        const key = keys[0];
        const raw = values.get(key);
        if (!raw) return script.includes('attempts = attempts + 1') ? -1 : 0;

        const challenge = JSON.parse(raw) as {
          codeHash: string;
          userId: number;
          accountId: number;
          attempts: number;
        };
        if (script.includes('attempts = attempts + 1')) {
          if (challenge.codeHash !== args[0]) return -1;
          challenge.attempts += 1;
          if (challenge.attempts > Number(args[1])) {
            values.delete(key);
            return -2;
          }
          values.set(key, JSON.stringify(challenge));
          return challenge.attempts;
        }

        if (
          challenge.codeHash !== args[0] ||
          String(challenge.userId) !== args[1] ||
          String(challenge.accountId) !== args[2]
        ) {
          return 0;
        }
        values.delete(key);
        return 1;
      }),
      del: jest.fn((key: string) => Number(values.delete(key))),
    };
    usersService = {
      findAllByEmail: jest.fn().mockResolvedValue([currentUser]),
      findById: jest.fn().mockResolvedValue(currentUser),
    };
    accountService = {
      findByUserId: jest.fn().mockResolvedValue(currentAccount),
      findById: jest.fn().mockResolvedValue(currentAccount),
      updatePasswordHash: jest.fn().mockResolvedValue(true),
    };
    emailSender = {
      assertAvailable: jest.fn(),
      sendPasswordResetCode: jest.fn().mockResolvedValue(undefined),
    };
    refreshSessionRepository = {
      revokeAllByAccountId: jest.fn().mockResolvedValue(undefined),
    };
    auditLogService = {
      record: jest.fn().mockResolvedValue(undefined),
    };
    transactionContext = {};
    runInTransaction = jest.fn(
      (work: (ctx: ITransactionContext) => Promise<unknown>) =>
        work(transactionContext),
    );
    const configService = {
      get: jest.fn().mockReturnValue(verificationSecret),
    } as unknown as ConfigService;
    const unitOfWork = {
      runInTransaction,
    } as unknown as IUnitOfWork;

    service = new PasswordResetService(
      usersService as unknown as UsersService,
      accountService as unknown as AccountService,
      redisService as unknown as RedisService,
      emailSender as unknown as EmailSenderService,
      configService,
      refreshSessionRepository as unknown as IRefreshSessionRepository,
      unitOfWork,
      auditLogService as unknown as AuditLogService,
    );
  });

  it('stores a hashed OTP and sends a generic response for an eligible email', async () => {
    const response = await service.requestReset({ email: ` ${email} ` });
    const sentEmail = emailSender.sendPasswordResetCode.mock.calls[0];
    const code = sentEmail?.[1];
    const challenge = JSON.parse(
      values.get(`auth:pwd-reset:${email}`) ?? '{}',
    ) as { codeHash: string; attempts: number };

    expect(response.message).toContain('Nếu email');
    expect(emailSender.sendPasswordResetCode).toHaveBeenCalledWith(
      email,
      expect.stringMatching(/^\d{6}$/),
    );
    expect(redisService.set).toHaveBeenNthCalledWith(
      1,
      `auth:pwd-reset:cooldown:${email}`,
      '1',
      { ttlSec: 60, ifNotExists: true },
    );
    expect(redisService.set).toHaveBeenNthCalledWith(
      2,
      `auth:pwd-reset:${email}`,
      expect.any(String),
      { ttlSec: 300 },
    );
    expect(challenge.attempts).toBe(0);
    expect(challenge.codeHash).toBe(
      createHmac('sha256', verificationSecret)
        .update(`${email}:${code}`)
        .digest('hex'),
    );
    expect(values.get(`auth:pwd-reset:${email}`)).not.toContain(code);
  });

  it('does not disclose whether an email belongs to an account', async () => {
    usersService.findAllByEmail.mockResolvedValue([]);

    const response = await service.requestReset({ email });

    expect(response.message).toContain('Nếu email');
    expect(emailSender.sendPasswordResetCode).not.toHaveBeenCalled();
  });

  it('surfaces email delivery failures and clears the OTP challenge and cooldown', async () => {
    emailSender.sendPasswordResetCode.mockRejectedValue(
      new ServiceUnavailableException('SMTP unavailable'),
    );

    await expect(service.requestReset({ email })).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(values.has(`auth:pwd-reset:${email}`)).toBe(false);
    expect(values.has(`auth:pwd-reset:cooldown:${email}`)).toBe(false);
  });

  it('deletes the challenge after more than five incorrect codes', async () => {
    await service.requestReset({ email });
    const invalidRequest = {
      email,
      code: '000000',
      newPassword: 'new-password',
    };

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(service.confirmReset(invalidRequest)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }

    await expect(service.confirmReset(invalidRequest)).rejects.toMatchObject({
      status: 429,
    });
    expect(values.has(`auth:pwd-reset:${email}`)).toBe(false);
    expect(accountService.updatePasswordHash).not.toHaveBeenCalled();
  });

  it('rejects an expired OTP without changing the password', async () => {
    await service.requestReset({ email });
    values.delete(`auth:pwd-reset:${email}`);

    await expect(
      service.confirmReset({
        email,
        code: '123456',
        newPassword: 'new-password',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(accountService.updatePasswordHash).not.toHaveBeenCalled();
  });

  it('changes the password and revokes refresh sessions after a valid OTP', async () => {
    await service.requestReset({ email });
    const sentEmail = emailSender.sendPasswordResetCode.mock.calls[0];
    const code = sentEmail?.[1];
    if (!code) throw new Error('Expected the reset email to contain an OTP');

    const response = await service.confirmReset({
      email,
      code,
      newPassword: 'new-secure-password',
    });
    const [, passwordHash] =
      accountService.updatePasswordHash.mock.calls[0] ?? [];

    expect(response.message).toContain('thành công');
    expect(passwordHash).toEqual(expect.any(String));
    await expect(
      bcrypt.compare('new-secure-password', passwordHash ?? ''),
    ).resolves.toBe(true);
    expect(runInTransaction).toHaveBeenCalledTimes(1);
    expect(refreshSessionRepository.revokeAllByAccountId).toHaveBeenCalledWith(
      currentAccount.id,
      transactionContext,
    );
    expect(auditLogService.record).toHaveBeenCalledWith(
      {
        actorUserId: currentUser.id,
        action: 'PASSWORD_RESET',
        entityType: 'account',
        entityId: String(currentAccount.id),
      },
      transactionContext,
    );
    expect(values.has(`auth:pwd-reset:${email}`)).toBe(false);
  });

  it('enforces the cooldown before looking up or emailing the account', async () => {
    await service.requestReset({ email });
    await service.requestReset({ email });

    expect(usersService.findAllByEmail).toHaveBeenCalledTimes(1);
    expect(emailSender.sendPasswordResetCode).toHaveBeenCalledTimes(1);
  });
});
