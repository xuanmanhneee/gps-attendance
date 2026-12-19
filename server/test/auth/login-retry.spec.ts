import { createHttpClient } from '@gps-attendance/shared';

const client = createHttpClient('http://localhost');
const busy = () =>
  Response.json(
    { success: false, code: 'SERVICE_UNAVAILABLE', message: 'busy' },
    { status: 503, headers: { 'Retry-After': '2' } },
  );

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('dừng ngay khi đăng nhập thành công và giữ nguyên dữ liệu gửi', async () => {
  jest.useFakeTimers();
  const send = jest
    .spyOn(global, 'fetch')
    .mockResolvedValueOnce(busy())
    .mockResolvedValueOnce(
      Response.json({ success: true, data: { accessToken: 'ok' } }),
    );
  const login = client.post('/v2/user/auth/login', {
    username: 'sv01',
    password: 'test',
  });
  await jest.advanceTimersByTimeAsync(5000);
  await expect(login).resolves.toEqual({ accessToken: 'ok' });
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1][1]?.body).toBe(send.mock.calls[0][1]?.body);
});

it.each(['user', 'admin'])(
  'đăng nhập %s thử lại tối đa hai lần khi quá tải',
  async (clientName) => {
    jest.useFakeTimers();
    jest.spyOn(Math, 'random').mockReturnValue(0.5);
    const send = jest
      .spyOn(global, 'fetch')
      .mockImplementation(async () => busy());
    const result = expect(
      client.post('/v2/' + clientName + '/auth/login', {}),
    ).rejects.toMatchObject({ status: 503 });
    await jest.advanceTimersByTimeAsync(3499);
    expect(send).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(3501);
    await result;
    expect(send).toHaveBeenCalledTimes(3);
  },
);

it.each([
  '/v2/user/auth/refresh',
  '/v2/admin/auth/logout',
  '/v2/attendance/check-in',
])('không gửi lại %s', async (path) => {
  const send = jest.spyOn(global, 'fetch').mockResolvedValueOnce(busy());
  await expect(client.post(path)).rejects.toMatchObject({ status: 503 });
  expect(send).toHaveBeenCalledTimes(1);
});

it.each([401, 429, 503])(
  'không thử lại khi HTTP %i thiếu tín hiệu quá tải',
  async (status) => {
    const send = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        Response.json(
          { success: false, code: 'SERVICE_UNAVAILABLE', message: 'error' },
          { status, headers: status === 503 ? {} : { 'Retry-After': '2' } },
        ),
      );
    await expect(client.post('/v2/user/auth/login')).rejects.toMatchObject({
      status,
    });
    expect(send).toHaveBeenCalledTimes(1);
  },
);
