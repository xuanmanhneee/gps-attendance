import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy blacklist reads', () => {
  const config = {
    get: jest.fn().mockReturnValue(undefined),
    getOrThrow: jest.fn().mockReturnValue('test-secret'),
  };
  const redis = {
    areTokensBlacklisted: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('checks token and JTI blacklist entries in one Redis pipeline', async () => {
    redis.areTokensBlacklisted.mockResolvedValue([false, false]);
    const strategy = new JwtStrategy(config as never, redis as never);

    await expect(
      strategy.validate(
        { headers: { authorization: 'Bearer access-token' } },
        { sub: 17, username: 'student', role: 'participant', jti: 'jti-17' },
      ),
    ).resolves.toEqual({
      userId: 17,
      username: 'student',
      role: 'participant',
    });

    expect(redis.areTokensBlacklisted).toHaveBeenCalledWith([
      { token: 'access-token', namespace: 'token' },
      { token: 'jti-17', namespace: 'jti' },
    ]);
  });

  it('rejects a revoked JTI when no raw token is available to the strategy', async () => {
    redis.areTokensBlacklisted.mockResolvedValue([true]);
    const strategy = new JwtStrategy(config as never, redis as never);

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
