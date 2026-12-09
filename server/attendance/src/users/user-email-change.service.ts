import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { UserErrorCode } from '@gps-attendance/shared';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { RedisService } from '../redis/redis.service';
import type { User } from './user.model';
import { UsersService } from './users.service';
import { EmailSenderService } from './email-sender.service';

const EMAIL_CHANGE_TTL_SECONDS = 600;
const EMAIL_CHANGE_COOLDOWN_SECONDS = 60;
const EMAIL_CHANGE_MAX_ATTEMPTS = 5;

const INCREMENT_ATTEMPT_SCRIPT = `
local attempts = redis.call('INCR', KEYS[1])
if attempts == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return attempts
`;

const DELETE_CHALLENGE_SCRIPT = `
return redis.call('DEL', KEYS[1], KEYS[2])
`;

const CONSUME_CHALLENGE_SCRIPT = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then
  return 0
end
redis.call('DEL', KEYS[1], KEYS[2], KEYS[3])
return 1
`;

interface EmailChangeChallenge {
  email: string;
  codeHash: string;
}

@Injectable()
export class UserEmailChangeService {
  constructor(
    private readonly usersService: UsersService,
    private readonly redisService: RedisService,
    private readonly emailSender: EmailSenderService,
    private readonly configService: ConfigService,
  ) {}

  async requestChange(userId: number, requestedEmail: string): Promise<void> {
    this.emailSender.assertAvailable();
    const secret = this.getVerificationSecret();
    const user = await this.usersService.findById(userId);

    if (!user) {
      throw new NotFoundException({
        code: UserErrorCode.NOT_FOUND,
        message: 'Không tìm thấy người dùng.',
      });
    }

    const email = requestedEmail.trim().toLowerCase();
    const isCurrentEmail = user.email?.trim().toLowerCase() === email;
    if (isCurrentEmail && user.emailVerified) {
      throw new BadRequestException({
        code: UserErrorCode.EMAIL_UNCHANGED,
        message: 'Email mới giống email hiện tại.',
      });
    }

    await this.ensureEmailAvailable(email, userId);

    const cooldownKey = this.cooldownKey(userId);
    const cooldown = await this.redisService.set(cooldownKey, '1', {
      ttlSec: EMAIL_CHANGE_COOLDOWN_SECONDS,
      ifNotExists: true,
    });
    if (cooldown !== 'OK') {
      throw new HttpException(
        {
          code: UserErrorCode.EMAIL_VERIFICATION_RATE_LIMITED,
          message: 'Vui lòng đợi một phút trước khi yêu cầu mã mới.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const challenge: EmailChangeChallenge = {
      email,
      codeHash: this.hashCode(secret, userId, email, code),
    };

    await this.redisService.set(
      this.challengeKey(userId),
      JSON.stringify(challenge),
      { ttlSec: EMAIL_CHANGE_TTL_SECONDS },
    );
    try {
      await this.emailSender.sendEmailChangeCode(email, code);
    } catch (error) {
      await this.deleteChallenge(userId);
      throw error;
    }
  }

  async getPendingEmail(userId: number): Promise<string | null> {
    const rawChallenge = await this.redisService.get(this.challengeKey(userId));
    return rawChallenge ? this.parseChallenge(rawChallenge).email : null;
  }

  async confirmChange(userId: number, code: string): Promise<User> {
    const rawChallenge = await this.redisService.get(this.challengeKey(userId));
    if (!rawChallenge) {
      throw this.invalidCodeException();
    }

    const challenge = this.parseChallenge(rawChallenge);
    const attempts = Number(
      await this.redisService.eval(
        INCREMENT_ATTEMPT_SCRIPT,
        [this.attemptKey(userId)],
        [String(EMAIL_CHANGE_TTL_SECONDS)],
      ),
    );
    if (!Number.isSafeInteger(attempts) || attempts < 1) {
      throw new InternalServerErrorException(
        'Không thể kiểm tra số lần xác minh email.',
      );
    }

    if (attempts > EMAIL_CHANGE_MAX_ATTEMPTS) {
      await this.deleteChallenge(userId);
      throw new HttpException(
        {
          code: UserErrorCode.EMAIL_VERIFICATION_RATE_LIMITED,
          message: 'Đã vượt quá số lần nhập mã xác minh. Hãy yêu cầu mã mới.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const secret = this.getVerificationSecret();
    const expectedHash = Buffer.from(
      this.hashCode(secret, userId, challenge.email, code),
      'hex',
    );
    const storedHash = Buffer.from(challenge.codeHash, 'hex');
    if (!timingSafeEqual(expectedHash, storedHash)) {
      if (attempts >= EMAIL_CHANGE_MAX_ATTEMPTS) {
        await this.deleteChallenge(userId);
        throw new HttpException(
          {
            code: UserErrorCode.EMAIL_VERIFICATION_RATE_LIMITED,
            message: 'Đã vượt quá số lần nhập mã xác minh. Hãy yêu cầu mã mới.',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw this.invalidCodeException();
    }

    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new NotFoundException({
        code: UserErrorCode.NOT_FOUND,
        message: 'Không tìm thấy người dùng.',
      });
    }

    await this.ensureEmailAvailable(challenge.email, userId);

    const consumed = Number(
      await this.redisService.eval(
        CONSUME_CHALLENGE_SCRIPT,
        [
          this.challengeKey(userId),
          this.attemptKey(userId),
          this.cooldownKey(userId),
        ],
        [rawChallenge],
      ),
    );
    if (consumed !== 1) {
      throw this.invalidCodeException();
    }

    const updatedUser = await this.usersService.updateProfile(userId, {
      email: challenge.email,
      emailVerified: true,
    });
    if (!updatedUser) {
      throw new NotFoundException({
        code: UserErrorCode.NOT_FOUND,
        message: 'Không tìm thấy người dùng.',
      });
    }

    return updatedUser;
  }

  private async ensureEmailAvailable(
    email: string,
    currentUserId: number,
  ): Promise<void> {
    const matchingUsers = await this.usersService.findAllByEmail(email);
    if (matchingUsers.some((user) => user.id !== currentUserId)) {
      throw new ConflictException({
        code: UserErrorCode.EMAIL_ALREADY_IN_USE,
        message: 'Email này đã được sử dụng.',
      });
    }
  }

  private getVerificationSecret(): string {
    const secret = this.configService
      .get<string>('EMAIL_VERIFICATION_SECRET')
      ?.trim();
    if (!secret || secret.length < 32) {
      throw new ServiceUnavailableException({
        code: UserErrorCode.EMAIL_VERIFICATION_UNAVAILABLE,
        message: 'EMAIL_VERIFICATION_SECRET chưa được cấu hình an toàn.',
      });
    }
    return secret;
  }

  private hashCode(
    secret: string,
    userId: number,
    email: string,
    code: string,
  ): string {
    return createHmac('sha256', secret)
      .update(`${userId}:${email}:${code}`)
      .digest('hex');
  }

  private parseChallenge(raw: string): EmailChangeChallenge {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      throw new InternalServerErrorException(
        'Dữ liệu xác minh email không hợp lệ trong Redis.',
      );
    }

    if (
      typeof value !== 'object' ||
      value === null ||
      !('email' in value) ||
      typeof value.email !== 'string' ||
      !('codeHash' in value) ||
      typeof value.codeHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(value.codeHash)
    ) {
      throw new InternalServerErrorException(
        'Dữ liệu xác minh email không hợp lệ trong Redis.',
      );
    }

    return { email: value.email, codeHash: value.codeHash };
  }

  private invalidCodeException(): BadRequestException {
    return new BadRequestException({
      code: UserErrorCode.EMAIL_VERIFICATION_INVALID,
      message: 'Mã xác minh không hợp lệ hoặc đã hết hạn.',
    });
  }

  private async deleteChallenge(userId: number): Promise<void> {
    await this.redisService.eval(
      DELETE_CHALLENGE_SCRIPT,
      [this.challengeKey(userId), this.attemptKey(userId)],
      [],
    );
  }

  private challengeKey(userId: number): string {
    return `users:email-change:challenge:${userId}`;
  }

  private attemptKey(userId: number): string {
    return `users:email-change:attempts:${userId}`;
  }

  private cooldownKey(userId: number): string {
    return `users:email-change:cooldown:${userId}`;
  }
}
