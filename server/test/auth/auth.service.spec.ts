import { UnauthorizedException } from '@nestjs/common';

import { AuthService } from '../../src/auth/auth.service';

describe('AuthService.refresh', () => {
  const accounts = {
    findAccess: jest.fn(),
    findById: jest.fn(),
    findByUserId: jest.fn(),
  };

  const jwt = { sign: jest.fn(() => 'new-access') };
  const refreshSessions = { rotate: jest.fn(), create: jest.fn() };
  const unitOfWork = {
    runInTransaction: jest.fn((work: (ctx: object) => Promise<unknown>) =>
      work({}),
    ),
  };
  const service = new AuthService(
    accounts as never,
    jwt as never,
    refreshSessions as never,
    unitOfWork as never,
    {} as never,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    unitOfWork.runInTransaction.mockImplementation(
      (work: (ctx: object) => Promise<unknown>) => work({}),
    );
    jwt.sign.mockReturnValue('new-access');
    refreshSessions.rotate.mockResolvedValue({ accountId: 2, sid: 'next' });
    refreshSessions.create.mockResolvedValue('current');
    accounts.findById.mockResolvedValue({
      id: 2,
      userId: 7,
      username: 'organizer',
      status: 'active',
    });
    accounts.findByUserId.mockResolvedValue({
      id: 2,
      userId: 7,
      username: 'organizer',
      status: 'active',
    });
    accounts.findAccess.mockResolvedValue({
      userId: 7,
      permissions: ['dashboard.login'],
    });
  });

  it('đăng nhập luôn trả một LoginResponse có đủ hai token', async () => {
    const result = await service.login({ userId: 7 }, 'dashboard.login');
    expect(jwt.sign).toHaveBeenCalledWith({ sub: 7, ver: 2, sid: 'current' });

    expect(result.accessToken).toBe('new-access');
    expect(result.refreshToken).toEqual(expect.any(String));
    expect(refreshSessions.create).toHaveBeenCalledTimes(1);
  });

  it('cho làm mới phiên dashboard khi có quyền dashboard.login', async () => {
    const result = await service.refresh('current-refresh', 'dashboard.login');
    expect(accounts.findById).toHaveBeenCalledWith(2, {});
    expect(jwt.sign).toHaveBeenCalledWith({ sub: 7, ver: 2, sid: 'next' });

    expect(result.accessToken).toBe('new-access');
    expect(result.refreshToken).toEqual(expect.any(String));
    expect(refreshSessions.rotate).toHaveBeenCalledTimes(1);
  });

  it('endpoint user không chấp nhận refresh token của organizer', async () => {
    await expect(
      service.refresh('current-refresh', 'mobile.login'),
    ).rejects.toThrow(UnauthorizedException);
  });
});
