import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtStrategy } from '../../src/auth/strategies/jwt.strategy';
import { JwtAuthGuard } from '../../src/auth/guards/jwt-auth.guard';

const payload = {
  sub: 1,
  ver: 2,
  sid: 'ea43f97d-9f30-4fe8-85a2-61aa52ccf443',
} as const;
const other = 'ea43f97d-9f30-4fe8-85a2-61aa52ccf444';
const user = { userId: 1, username: 'current' };

it('gom theo session id, kiểm tra từng phiên và đọc lại khi tài khoản bị khóa', async () => {
  const findActiveUsers = jest
    .fn()
    .mockResolvedValueOnce([{ ...user, sid: payload.sid }])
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
      strategy.validate({ ...payload, sub: 2, sid: other }),
    ).rejects.toBeInstanceOf(UnauthorizedException),
    expect(
      strategy.validate({ ...payload, role: 'admin' } as typeof payload),
    ).rejects.toBeInstanceOf(UnauthorizedException),
  ]);
  expect(findActiveUsers).toHaveBeenCalledTimes(1);
  expect(findActiveUsers).toHaveBeenCalledWith([payload.sid, other]);
  await expect(strategy.validate(payload)).rejects.toBeInstanceOf(
    UnauthorizedException,
  );
  expect(findActiveUsers).toHaveBeenCalledTimes(2);
});

it('từ chối JWT đời cũ trước khi đọc DB', async () => {
  const strategy = new JwtStrategy(
    new ConfigService({ JWT_SECRET: 'test' }),
    {} as never,
  );
  await expect(
    strategy.validate({ sub: 1, role: 'participant' } as never),
  ).rejects.toBeInstanceOf(UnauthorizedException);
});

it('không trả lỗi token khi truy vấn lỗi và không giữ lại đợt lỗi', async () => {
  const failure = new Error('timeout');
  const findActiveUsers = jest
    .fn()
    .mockRejectedValueOnce(failure)
    .mockResolvedValue([{ ...user, sid: payload.sid }]);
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
