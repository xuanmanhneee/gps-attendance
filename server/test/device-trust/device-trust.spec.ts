import {
  type ExecutionContext,
  type INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from '../../src/auth/guards/jwt-auth.guard';
import { ResponseInterceptor } from '../../src/common/interceptors/response.interceptor';
import { DeviceTrustModule } from '../../src/device-trust/device-trust.module';
import { DeviceTrustService } from '../../src/device-trust/device-trust.service';
import { PrismaService } from '../../src/prisma/prisma.service';

jest.mock('../../src/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

describe('DeviceTrustModule', () => {
  const url = '/v0/admin/devices';
  const row = {
    id: 1,
    userId: 7,
    user: { code: 'P7', fullname: 'An' },
    deviceId: 'old',
    platform: 'android',
    model: 'Pixel',
    trustStatus: 'UNVERIFIED',
    blockedAt: null,
    firstSeenAt: new Date(),
    lastSeenAt: new Date(),
  };
  const devices = {
    findUnique: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    count: jest.fn(),
    findMany: jest.fn(),
    upsert: jest.fn(),
  };
  const auditLog = { create: jest.fn() };
  const tx = { registeredDevice: devices, auditLog };
  let app: INestApplication;
  let role: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [DeviceTrustModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        ...tx,
        $transaction: (
          work: ((db: typeof tx) => Promise<unknown>) | Promise<unknown>[],
        ) => (Array.isArray(work) ? Promise.all(work) : work(tx)),
      })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate(ctx: ExecutionContext) {
          ctx.switchToHttp().getRequest().user = { userId: 42, role };
          return true;
        },
      })
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    app.useGlobalInterceptors(new ResponseInterceptor());
    await app.init();
  });
  afterAll(() => app.close());
  beforeEach(() => {
    role = 'admin';
    jest.resetAllMocks();
    devices.findUnique.mockResolvedValue(row);
    devices.update.mockImplementation(({ data }) =>
      Promise.resolve({ ...row, ...data }),
    );
  });

  it('không cho participant xem hoặc sửa thiết bị', async () => {
    role = 'participant';
    await request(app.getHttpServer()).get(url).expect(403);
    await request(app.getHttpServer())
      .delete(url + '/1')
      .expect(403);
    expect(devices.delete).not.toHaveBeenCalled();
  });

  it('organizer lọc danh sách, phân trang và nhận đúng một lớp ApiResponse', async () => {
    role = 'organizer';
    devices.count.mockResolvedValue(3);
    devices.findMany.mockResolvedValue([row]);
    const res = await request(app.getHttpServer())
      .get(url + '?page=2&limit=2&trustStatus=UNVERIFIED')
      .expect(200);
    expect(devices.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 2,
        take: 2,
        where: { trustStatus: 'UNVERIFIED' },
      }),
    );
    expect(res.body).toMatchObject({
      success: true,
      data: { items: [{ userCode: 'P7' }], totalPages: 2 },
    });
  });

  it('không ghi đè trạng thái khi thiết bị đã chặn điểm danh lại', async () => {
    devices.upsert.mockResolvedValue({ trustStatus: 'BLOCKED' });
    const device = {
      deviceId: 'old',
      platform: 'android' as const,
      model: 'Pixel',
    };
    await expect(app.get(DeviceTrustService).register(7, device)).resolves.toBe(
      'BLOCKED',
    );
    expect(devices.upsert.mock.calls[0][0].update).not.toHaveProperty(
      'trustStatus',
    );
    expect(devices.upsert.mock.calls[0][0].where).toEqual({
      userId_deviceId: { userId: 7, deviceId: 'old' },
    });
  });

  it('chặn máy và lưu người thao tác vào nhật ký', async () => {
    await request(app.getHttpServer())
      .patch(url + '/1/trust')
      .send({ trustStatus: 'BLOCKED', note: 'test' })
      .expect(200);
    expect(auditLog.create.mock.calls[0][0].data).toMatchObject({
      actorId: 42,
      reason: 'test',
      action: 'DEVICE_TRUST_UPDATED',
      oldValue: { trustStatus: 'UNVERIFIED' },
      newValue: { trustStatus: 'BLOCKED', blockedAt: expect.any(String) },
    });
  });

  it('gộp máy đã đăng ký của cùng người dùng khi thay thế', async () => {
    devices.findUnique
      .mockResolvedValueOnce(row)
      .mockResolvedValueOnce({ ...row, id: 2, deviceId: 'new' });
    const res = await request(app.getHttpServer())
      .post(url + '/1/replace')
      .send({ newDeviceId: ' new ' })
      .expect(201);
    expect(devices.findUnique.mock.calls[1][0].where).toEqual({
      userId_deviceId: { userId: 7, deviceId: 'new' },
    });
    expect(devices.delete).toHaveBeenCalledWith({ where: { id: 2 } });
    expect(res.body.data).toMatchObject({
      deviceId: 'new',
      trustStatus: 'TRUSTED',
    });
  });

  it('xóa liên kết và báo đúng mã khi không tìm thấy máy', async () => {
    await request(app.getHttpServer())
      .delete(url + '/1?note=reset')
      .expect(200);
    expect(auditLog.create.mock.calls[0][0].data).toMatchObject({
      action: 'DEVICE_RESET',
      reason: 'reset',
    });
    devices.findUnique.mockResolvedValue(null);
    const res = await request(app.getHttpServer())
      .delete(url + '/1')
      .expect(404);
    expect(res.body.code).toBe('DEVICE_TRUST_NOT_FOUND');
    expect(devices.delete).toHaveBeenCalledTimes(1);
  });

  it('kiểm tra dữ liệu đầu vào trước khi ghi', async () => {
    await request(app.getHttpServer())
      .get(url + '?page=abc')
      .expect(400);
    await request(app.getHttpServer())
      .patch(url + '/1/trust')
      .send({ trustStatus: 'unknown' })
      .expect(400);
    await request(app.getHttpServer())
      .post(url + '/1/replace')
      .send({ newDeviceId: '  ' })
      .expect(400);
    expect(devices.update).not.toHaveBeenCalled();
  });
});
