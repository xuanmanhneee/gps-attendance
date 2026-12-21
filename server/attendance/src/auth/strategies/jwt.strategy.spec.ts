import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy blacklist reads', () => {
  const config = {
    get: jest.fn().mockReturnValue(undefined),
    getOrThrow: jest.fn().mockReturnValue('test-secret'),
  };
  const redis = {
    areTokensBlacklisted: jest.fn(),
  };
  const accounts = {
    findByUserId: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    accounts.findByUserId.mockResolvedValue({
      status: 'active',
      mustChangePassword: false,
    });
  });

  it('checks token and JTI blacklist entries in one Redis pipeline', async () => {
    redis.areTokensBlacklisted.mockResolvedValue([false, false]);
    const strategy = new JwtStrategy(config as never, redis as never, accounts as never);

    await expect(
      strategy.validate(
        { headers: { authorization: 'Bearer access-token' } },
        { sub: 17, username: 'student', role: 'participant', jti: 'jti-17' },
      ),
    ).resolves.toEqual({
      userId: 17,
      username: 'student',
      role: 'participant',
      mustChangePassword: false,
    });

    expect(redis.areTokensBlacklisted).toHaveBeenCalledWith([
      { token: 'access-token', namespace: 'token' },
      { token: 'jti-17', namespace: 'jti' },
    ]);
  });

  it('rejects access tokens immediately after the account is locked', async () => {
    redis.areTokensBlacklisted.mockResolvedValue([false]);
    accounts.findByUserId.mockResolvedValue({
      status: 'locked',
      mustChangePassword: false,
    });
    const strategy = new JwtStrategy(config as never, redis as never, accounts as never);

    await expect(
      strategy.validate(
        { headers: { authorization: 'Bearer access-token' } },
        { sub: 17, username: 'student', role: 'participant', jti: 'jti-17' },
      ),
    ).rejects.toMatchObject({
      response: { message: 'Account is disabled or locked' },
    });
  });

  it('rejects a revoked JTI when no raw token is available to the strategy', async () => {
    redis.areTokensBlacklisted.mockResolvedValue([true]);
    const strategy = new JwtStrategy(config as never, redis as never, accounts as never);

    await expect(
      strategy.validate(
        { headers: {} },
        { sub: 17, username: 'student', role: 'participant', jti: 'jti-17' },
      ),
    ).rejects.toMatchObject({
      response: { message: 'Session token has been revoked' },
    });
  });
});
