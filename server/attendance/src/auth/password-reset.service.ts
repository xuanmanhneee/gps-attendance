import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthErrorCode } from '@gps-attendance/shared';
import * as bcrypt from 'bcryptjs';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { AccountService } from '../account/account.service';
import { EmailSenderService } from '../users/email-sender.service';
import { UsersService } from '../users/users.service';
import { RedisService } from '../redis/redis.service';
import { UNIT_OF_WORK } from '../common/unit-of-work/unit-of-work.token';
import type { IUnitOfWork } from '../common/unit-of-work/unit-of-work.interface';
import { AuditLogService } from '../common/audit/audit-log.service';
import { REFRESH_SESSION_REPOSITORY } from './refresh-session.repository.token';
import type { IRefreshSessionRepository } from './refresh-session.repository';
import type {
  ConfirmPasswordResetRequest,
  PasswordResetResponse,
  RequestPasswordResetRequest,
} from '@gps-attendance/shared';

const PASSWORD_RESET_TTL_SECONDS = 300;
const PASSWORD_RESET_COOLDOWN_SECONDS = 60;
const PASSWORD_RESET_MAX_ATTEMPTS = 5;

const INCREMENT_ATTEMPT_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return -1 end
local challenge = cjson.decode(raw)
if challenge.codeHash ~= ARGV[1] then return -1 end
local attempts = tonumber(challenge.attempts) or 0
attempts = attempts + 1
if attempts > tonumber(ARGV[2]) then
  redis.call('DEL', KEYS[1])
  return -2
end
local ttl = redis.call('TTL', KEYS[1])
if ttl <= 0 then
  redis.call('DEL', KEYS[1])
  return -1
end
challenge.attempts = attempts
redis.call('SET', KEYS[1], cjson.encode(challenge), 'EX', ttl)
return attempts
`;

const CONSUME_CHALLENGE_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local challenge = cjson.decode(raw)
if challenge.codeHash ~= ARGV[1]
  or tostring(challenge.userId) ~= ARGV[2]
  or tostring(challenge.accountId) ~= ARGV[3] then
  return 0
end
redis.call('DEL', KEYS[1])
return 1
`;

interface PasswordResetChallenge {
  email: string;
  userId: number;
  accountId: number;
  codeHash: string;
  attempts: number;
}

@Injectable()
export class PasswordResetService {
  private readonly requestMessage =
    'Nếu email được liên kết với một tài khoản đã xác minh, mã xác nhận sẽ được gửi đến email đó.';

  constructor(
    private readonly usersService: UsersService,
    private readonly accountService: AccountService,
    private readonly redisService: RedisService,
    private readonly emailSender: EmailSenderService,
    private readonly configService: ConfigService,
    @Inject(REFRESH_SESSION_REPOSITORY)
    private readonly refreshSessionRepository: IRefreshSessionRepository,
    @Inject(UNIT_OF_WORK)
    private readonly unitOfWork: IUnitOfWork,
    private readonly auditLogService: AuditLogService,
  ) {}

  async requestReset(
    request: RequestPasswordResetRequest,
  ): Promise<PasswordResetResponse> {
    const email = this.normalizeEmail(request.email);
    this.getVerificationSecret();
    this.emailSender.assertAvailable();

    const cooldownKey = this.cooldownKey(email);
    const cooldown = await this.redisService.set(cooldownKey, '1', {
      ttlSec: PASSWORD_RESET_COOLDOWN_SECONDS,
      ifNotExists: true,
    });
    if (cooldown !== 'OK') {
      return { message: this.requestMessage };
    }

    const matchingUsers = await this.usersService.findAllByEmail(email);
    const user = matchingUsers[0];
    if (matchingUsers.length !== 1 || !user || user.emailVerified !== true) {
      return { message: this.requestMessage };
    }

    const account = await this.accountService.findByUserId(user.id);
    if (!account || account.status !== 'active') {
      return { message: this.requestMessage };
    }

    const secret = this.getVerificationSecret();
    const code = randomInt(100_000, 1_000_000).toString();
    const challenge: PasswordResetChallenge = {
      email,
      userId: user.id,
      accountId: account.id,
      codeHash: this.hashCode(secret, email, code),
      attempts: 0,
    };
    const challengeKey = this.challengeKey(email);

    try {
      await this.redisService.set(challengeKey, JSON.stringify(challenge), {
        ttlSec: PASSWORD_RESET_TTL_SECONDS,
      });
    } catch (error) {
      await this.redisService.del(cooldownKey);
      throw error;
    }

    try {
      await this.emailSender.sendPasswordResetCode(email, code);
    } catch (error) {
      await Promise.all([
        this.redisService.del(challengeKey),
        this.redisService.del(cooldownKey),
      ]);
      throw error;
    }

    return { message: this.requestMessage };
  }

  async confirmReset(
    request: ConfirmPasswordResetRequest,
  ): Promise<PasswordResetResponse> {
    const email = this.normalizeEmail(request.email);
    const challengeKey = this.challengeKey(email);
    const rawChallenge = await this.redisService.get(challengeKey);
    if (!rawChallenge) {
      throw this.invalidCodeException();
    }

    const challenge = this.parseChallenge(rawChallenge);
    if (challenge.email !== email) {
      throw this.invalidCodeException();
    }

    const secret = this.getVerificationSecret();
    const expectedHash = Buffer.from(
      this.hashCode(secret, email, request.code),
      'hex',
    );
    const storedHash = Buffer.from(challenge.codeHash, 'hex');
    if (!timingSafeEqual(expectedHash, storedHash)) {
      const attempts = Number(
        await this.redisService.eval(
          INCREMENT_ATTEMPT_SCRIPT,
          [challengeKey],
          [challenge.codeHash, String(PASSWORD_RESET_MAX_ATTEMPTS)],
        ),
      );
      if (attempts === -2) {
        throw new HttpException(
          {
            code: AuthErrorCode.PASSWORD_RESET_TOO_MANY_ATTEMPTS,
            message: 'Đã vượt quá số lần nhập mã. Hãy yêu cầu mã mới.',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      if (attempts === -1) {
        throw this.invalidCodeException();
      }
      if (!Number.isSafeInteger(attempts) || attempts < 1) {
        throw new InternalServerErrorException(
          'Không thể cập nhật số lần xác nhận đặt lại mật khẩu.',
        );
      }
      throw this.invalidCodeException();
    }

    const user = await this.usersService.findById(challenge.userId);
    const account = await this.accountService.findById(challenge.accountId);
    if (
      !user ||
      user.emailVerified !== true ||
      this.normalizeEmail(user.email ?? '') !== email ||
      !account ||
      account.userId !== user.id ||
      account.status !== 'active'
    ) {
      throw this.invalidCodeException();
    }

    const passwordHash = await bcrypt.hash(request.newPassword, 10);
    const consumed = Number(
      await this.redisService.eval(
        CONSUME_CHALLENGE_SCRIPT,
        [challengeKey],
        [
          challenge.codeHash,
          String(challenge.userId),
          String(challenge.accountId),
        ],
      ),
    );
    if (consumed !== 1) {
      throw this.invalidCodeException();
    }

    await this.unitOfWork.runInTransaction(async (ctx) => {
      const updated = await this.accountService.updatePasswordHash(
        account.id,
        passwordHash,
        ctx,
      );
      if (!updated) {
        throw new InternalServerErrorException(
          'Không thể cập nhật mật khẩu tài khoản.',
        );
      }
      await this.refreshSessionRepository.revokeAllByAccountId(account.id, ctx);
      await this.auditLogService.record(
        {
          actorUserId: user.id,
          action: 'PASSWORD_RESET',
          entityType: 'account',
          entityId: String(account.id),
        },
        ctx,
      );
    });

    return { message: 'Mật khẩu đã được cập nhật thành công.' };
  }

  private getVerificationSecret(): string {
    const secret = this.configService
      .get<string>('EMAIL_VERIFICATION_SECRET')
      ?.trim();
    if (!secret || secret.length < 32) {
      throw new ServiceUnavailableException({
        code: AuthErrorCode.PASSWORD_RESET_UNAVAILABLE,
        message: 'Dịch vụ đặt lại mật khẩu chưa được cấu hình đầy đủ.',
      });
    }
    return secret;
  }

  private hashCode(secret: string, email: string, code: string): string {
    return createHmac('sha256', secret)
      .update(`${email}:${code}`)
      .digest('hex');
  }

  private parseChallenge(raw: string): PasswordResetChallenge {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      throw new InternalServerErrorException(
        'Dữ liệu đặt lại mật khẩu không hợp lệ trong Redis.',
      );
    }

    if (
      typeof value !== 'object' ||
      value === null ||
      !('email' in value) ||
      typeof value.email !== 'string' ||
      !('userId' in value) ||
      typeof value.userId !== 'number' ||
      !Number.isSafeInteger(value.userId) ||
      !('accountId' in value) ||
      typeof value.accountId !== 'number' ||
      !Number.isSafeInteger(value.accountId) ||
      !('codeHash' in value) ||
      typeof value.codeHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(value.codeHash) ||
      !('attempts' in value) ||
      typeof value.attempts !== 'number' ||
      !Number.isSafeInteger(value.attempts) ||
      value.attempts < 0
    ) {
      throw new InternalServerErrorException(
        'Dữ liệu đặt lại mật khẩu không hợp lệ trong Redis.',
      );
    }

    return {
      email: value.email,
      userId: value.userId,
      accountId: value.accountId,
      codeHash: value.codeHash,
      attempts: value.attempts,
    };
  }

  private invalidCodeException(): BadRequestException {
    return new BadRequestException({
      code: AuthErrorCode.PASSWORD_RESET_INVALID_CODE,
      message: 'Mã xác nhận không hợp lệ hoặc đã hết hạn.',
    });
  }

  private normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  private challengeKey(email: string): string {
    return `auth:pwd-reset:${email}`;
  }

  private cooldownKey(email: string): string {
    return `auth:pwd-reset:cooldown:${email}`;
  }
}
