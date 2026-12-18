import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtStrategy } from '../../src/auth/strategies/jwt.strategy';
import { JwtAuthGuard } from '../../src/auth/guards/jwt-auth.guard';

const payload = { sub: 1, role: 'participant', username: 'old' } as const;
const user = { userId: 1, role: 'participant', username: 'current' };

it('gom theo userId, kiểm tra từng role và đọc lại khi tài khoản bị khóa', async () => {
  const findActiveUsers = jest
    .fn()
    .mockResolvedValueOnce([user])
    .mockResolvedValue([]);
  const strategy = new JwtStrategy(new ConfigService({ JWT_SECRET: 'test' }), {
    findActiveUsers,
  } as never);
  await Promise.all([
    expect(strategy.validate(payload)).resolves.toEqual(user),
    expect(strategy.validate({ ...payload, sub: 2 })).rejects.toBeInstanceOf(
      UnauthorizedException,
    ),
    expect(
      strategy.validate({ ...payload, role: 'admin' }),
    ).rejects.toBeInstanceOf(UnauthorizedException),
  ]);
  expect(findActiveUsers).toHaveBeenCalledTimes(1);
  expect(findActiveUsers).toHaveBeenCalledWith([1, 2]);
  await expect(strategy.validate(payload)).rejects.toBeInstanceOf(
    UnauthorizedException,
  );
  expect(findActiveUsers).toHaveBeenCalledTimes(2);
});

it('không trả lỗi token khi truy vấn lỗi và không giữ lại đợt lỗi', async () => {
  const failure = new Error('timeout');
  const findActiveUsers = jest
    .fn()
    .mockRejectedValueOnce(failure)
    .mockResolvedValue([user]);
  const strategy = new JwtStrategy(new ConfigService({ JWT_SECRET: 'test' }), {
    findActiveUsers,
  } as never);
  await expect(strategy.validate(payload)).rejects.toBe(failure);
  const guard = new JwtAuthGuard();
  expect(() => guard.handleRequest(failure, null, null, {} as never)).toThrow(
    expect.objectContaining({ status: 503 }),
  );
  await expect(strategy.validate(payload)).resolves.toEqual(user);
});
