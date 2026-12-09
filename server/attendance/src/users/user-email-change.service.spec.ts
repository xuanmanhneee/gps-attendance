import { BadRequestException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { RedisService } from '../redis/redis.service';
import { EmailSenderService } from './email-sender.service';
import type { User } from './user.model';
import { UserEmailChangeService } from './user-email-change.service';
import { UsersService } from './users.service';

const verificationSecret = 'test-email-verification-secret-32-characters';
const currentUser: User = {
  id: 7,
  code: 'U007',
  role: 'participant',
  unitId: null,
  fullname: 'Test User',
  email: 'old@example.com',
  emailVerified: false,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
};

describe('UserEmailChangeService', () => {
  let service: UserEmailChangeService;
  let usersService: jest.Mocked<
    Pick<UsersService, 'findById' | 'findAllByEmail' | 'updateProfile'>
  >;
  let redisService: jest.Mocked<Pick<RedisService, 'get' | 'set' | 'eval'>>;
  let emailSender: jest.Mocked<
    Pick<EmailSenderService, 'assertAvailable' | 'sendEmailChangeCode'>
  >;

  beforeEach(() => {
    usersService = {
      findById: jest.fn().mockResolvedValue(currentUser),
      findAllByEmail: jest.fn().mockResolvedValue([]),
      updateProfile: jest.fn().mockResolvedValue({
        ...currentUser,
        email: 'new@example.com',
        emailVerified: true,
      }),
    };
    redisService = {
      get: jest.fn(),
      set: jest.fn().mockResolvedValue('OK'),
      eval: jest.fn().mockResolvedValue(1),
    };
    emailSender = {
      assertAvailable: jest.fn(),
      sendEmailChangeCode: jest.fn().mockResolvedValue(undefined),
    };
    const configService = {
      get: jest.fn().mockReturnValue(verificationSecret),
    } as unknown as ConfigService;

    service = new UserEmailChangeService(
      usersService as unknown as UsersService,
      redisService as unknown as RedisService,
      emailSender as unknown as EmailSenderService,
      configService,
    );
  });

  it('sends a code for a normalized, unused email', async () => {
    await service.requestChange(7, ' New@Example.com ');

    expect(emailSender.sendEmailChangeCode).toHaveBeenCalledWith(
      'new@example.com',
      expect.stringMatching(/^\d{6}$/),
    );
    expect(redisService.set).toHaveBeenNthCalledWith(
      1,
      'users:email-change:cooldown:7',
      '1',
      { ttlSec: 60, ifNotExists: true },
    );
    expect(redisService.set).toHaveBeenNthCalledWith(
      2,
      'users:email-change:challenge:7',
      expect.any(String),
      { ttlSec: 600 },
    );
  });

  it('sends a verification code to the current unverified email', async () => {
    usersService.findAllByEmail.mockResolvedValue([currentUser]);

    await service.requestChange(7, ' OLD@Example.com ');

    expect(emailSender.sendEmailChangeCode).toHaveBeenCalledWith(
      'old@example.com',
      expect.stringMatching(/^\d{6}$/),
    );
    expect(usersService.findAllByEmail).toHaveBeenCalledWith('old@example.com');
  });

  it('rejects sending a code to the unchanged verified email', async () => {
    usersService.findById.mockResolvedValue({
      ...currentUser,
      emailVerified: true,
    });

    await expect(
      service.requestChange(7, 'old@example.com'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(emailSender.sendEmailChangeCode).not.toHaveBeenCalled();
    expect(redisService.set).not.toHaveBeenCalled();
  });

  it('updates the email only after a valid code and consumes the challenge', async () => {
    const email = 'new@example.com';
    const code = '123456';
    const codeHash = createHmac('sha256', verificationSecret)
      .update(`7:${email}:${code}`)
      .digest('hex');
    const rawChallenge = JSON.stringify({ email, codeHash });
    redisService.get.mockResolvedValue(rawChallenge);
    redisService.eval.mockResolvedValueOnce(1).mockResolvedValueOnce(1);

    const updatedUser = await service.confirmChange(7, code);

    expect(usersService.updateProfile).toHaveBeenCalledWith(7, {
      email,
      emailVerified: true,
    });
    expect(updatedUser.email).toBe(email);
    expect(redisService.eval).toHaveBeenCalledTimes(2);
  });

  it('marks the current email verified after its code is confirmed', async () => {
    const email = 'old@example.com';
    const code = '123456';
    const codeHash = createHmac('sha256', verificationSecret)
      .update(`7:${email}:${code}`)
      .digest('hex');
    redisService.get.mockResolvedValue(JSON.stringify({ email, codeHash }));
    redisService.eval.mockResolvedValueOnce(1).mockResolvedValueOnce(1);

    await service.confirmChange(7, code);

    expect(usersService.updateProfile).toHaveBeenCalledWith(7, {
      email,
      emailVerified: true,
    });
  });

  it('returns the pending email without exposing the verification code', async () => {
    redisService.get.mockResolvedValue(
      JSON.stringify({
        email: 'new@example.com',
        codeHash: 'a'.repeat(64),
      }),
    );

    await expect(service.getPendingEmail(7)).resolves.toBe('new@example.com');
    expect(redisService.get).toHaveBeenCalledWith(
      'users:email-change:challenge:7',
    );
  });

  it('returns null when there is no pending email change', async () => {
    redisService.get.mockResolvedValue(null);

    await expect(service.getPendingEmail(7)).resolves.toBeNull();
  });

  it('removes a pending challenge when email delivery fails', async () => {
    emailSender.sendEmailChangeCode.mockRejectedValue(new Error('SMTP failed'));

    await expect(service.requestChange(7, 'new@example.com')).rejects.toThrow(
      'SMTP failed',
    );
    expect(redisService.eval).toHaveBeenCalledWith(
      expect.any(String),
      ['users:email-change:challenge:7', 'users:email-change:attempts:7'],
      [],
    );
  });

  it('rejects an incorrect code without changing the profile', async () => {
    const email = 'new@example.com';
    const codeHash = createHmac('sha256', verificationSecret)
      .update(`7:${email}:123456`)
      .digest('hex');
    redisService.get.mockResolvedValue(JSON.stringify({ email, codeHash }));
    redisService.eval.mockResolvedValueOnce(1);

    await expect(service.confirmChange(7, '000000')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(usersService.updateProfile).not.toHaveBeenCalled();
  });

  it('rejects an email already assigned to another user', async () => {
    usersService.findAllByEmail.mockResolvedValue([{ ...currentUser, id: 8 }]);

    await expect(
      service.requestChange(7, 'taken@example.com'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(emailSender.sendEmailChangeCode).not.toHaveBeenCalled();
    expect(redisService.set).not.toHaveBeenCalled();
  });
});
