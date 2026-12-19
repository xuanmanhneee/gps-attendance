import { actor, authenticated } from '../security/actor';
import { PermissionsModule } from '../../src/permissions/permissions.module';
import { PrismaModule } from '../../src/prisma/prisma.module';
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
import { LoggingModule } from '../../src/common/logging/logging.module';
import { DeviceTrustService } from '../../src/device-trust/device-trust.service';
import { PrismaService } from '../../src/prisma/prisma.service';

jest.mock('../../src/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

describe('DeviceTrustModule', () => {
  const url = '/v2/admin/devices';
  const row = {
    id: 1,
    userId: 7,
    user: { code: 'P7', fullname: 'An' },
    deviceId: 'old',
    fingerprint: 'a'.repeat(64),
    publicKey: 'pk',
    platform: 'android',
    model: 'Pixel',
    trustStatus: 'UNVERIFIED',
    blockedAt: null,
    firstSeenAt: new Date(),
    lastSeenAt: new Date(),
  };
  const devices = {
    updateManyAndReturn: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    count: jest.fn(),
    findMany: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
  };
  const auditLog = { create: jest.fn() };
  const tx = {
    registeredDevice: devices,
    auditLog,
    deviceRequest: { updateMany: jest.fn() },
  };
  let app: INestApplication;
  let grants: ReturnType<typeof actor>['grants'];

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        PermissionsModule,
        PrismaModule,
        DeviceTrustModule,
        LoggingModule,
      ],
    })
      .overrideProvider('REDIS')
      .useValue({ quit: async () => {}, scan: async () => ['0', []] })
      .overrideProvider(PrismaService)
      .useValue({
        sourceId: 1,
        ...tx,
        $transaction: (
          work: ((db: typeof tx) => Promise<unknown>) | Promise<unknown>[],
        ) => (Array.isArray(work) ? Promise.all(work) : work(tx)),
      })
      .overrideProvider(JwtAuthGuard)
      .useValue({
        canActivate(ctx: ExecutionContext) {
          ctx.switchToHttp().getRequest().user = actor(42, grants);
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
    grants = [
      { permission: 'device.read', scope: 'all' },
      { permission: 'device.reset', scope: 'all' },
      { permission: 'device.replace', scope: 'all' },
      { permission: 'device.trust', scope: 'all' },
    ];
    jest.resetAllMocks();
    devices.updateManyAndReturn.mockResolvedValue([]);
    devices.findUnique.mockResolvedValue(row);
    devices.update.mockImplementation(({ data }) =>
      Promise.resolve({ ...row, ...data }),
    );
  });

  it('chỉ đọc máy còn liên kết với chính người dùng, không trả khóa công khai', async () => {
    grants = [{ permission: 'device.read', scope: 'own' }];
    devices.findMany.mockResolvedValue([]);
    await request(app.getHttpServer()).get('/v2/devices/me').expect(200);
    expect(devices.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 42, resetAt: null, candidate: false },
        select: {
          id: true,
          deviceId: true,
          platform: true,
          model: true,
          fingerprint: true,
          trustStatus: true,
          successfulSessions: true,
          approved: true,
        },
      }),
    );
  });

  it('không cho người dùng xem hoặc sửa thiết bị của người khác', async () => {
    grants = [{ permission: 'device.read', scope: 'own' }];
    await request(app.getHttpServer()).get(url).expect(403);
    await request(app.getHttpServer())
      .delete(url + '/1')
      .expect(403);
    expect(devices.delete).not.toHaveBeenCalled();
  });

  it('quyền đọc toàn nguồn cho phép lọc danh sách, phân trang và nhận đúng một lớp ApiResponse', async () => {
    grants = [{ permission: 'device.read', scope: 'all' }];
    devices.count.mockResolvedValue(3);
    devices.findMany.mockResolvedValue([row]);
    const res = await request(app.getHttpServer())
      .get(url + '?page=2&limit=2&trustStatus=UNVERIFIED')
      .expect(200);
    expect(devices.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 2,
        take: 2,
        where: { trustStatus: 'UNVERIFIED', resetAt: null, candidate: false },
      }),
    );
    expect(res.body).toMatchObject({
      success: true,
      data: { items: [{ userCode: 'P7' }], totalPages: 2 },
    });
  });

  it('không ghi đè trạng thái khi thiết bị đã chặn điểm danh lại', async () => {
    devices.updateManyAndReturn.mockResolvedValue([
      { id: 1, trustStatus: 'BLOCKED' },
    ]);
    await expect(
      authenticated(app.get(DeviceTrustService)).register(
        7,
        { deviceId: 'old', platform: 'android', model: 'Pixel' },
        { fingerprint: row.fingerprint, publicKey: 'pk' },
      ),
    ).resolves.toEqual(expect.objectContaining({ trustStatus: 'BLOCKED' }));
    expect(devices.updateManyAndReturn).toHaveBeenCalledWith({
      where: {
        userId: 7,
        deviceId: 'old',
        fingerprint: row.fingerprint,
        publicKey: 'pk',
        resetAt: null,
        candidate: false,
        replacements: { none: { status: 'PENDING' } },
        requests: { none: { status: 'PENDING' } },
      },
      data: {
        platform: 'android',
        model: 'Pixel',
        lastSeenAt: expect.any(Date),
      },
      select: { id: true, trustStatus: true, approved: true, blockedAt: true },
    });
    expect(devices.findFirst).not.toHaveBeenCalled();
  });

  it('từ chối khi khóa đang liên kết có mã máy khác', async () => {
    devices.findFirst.mockResolvedValue(row);
    await expect(
      authenticated(app.get(DeviceTrustService)).register(
        7,
        { deviceId: 'other', platform: 'android', model: 'Pixel' },
        { fingerprint: row.fingerprint, publicKey: 'pk' },
      ),
    ).resolves.toBeNull();
    expect(devices.update).not.toHaveBeenCalled();
    expect(devices.create).not.toHaveBeenCalled();
  });

  it('thử lại đăng ký khi adapter-pg trả lỗi serialization lúc commit', async () => {
    const client = app.get(PrismaService);
    const transaction = jest.spyOn(client, '$transaction');
    transaction.mockRejectedValueOnce({ cause: { originalCode: '40001' } });
    devices.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    devices.create.mockImplementation(({ data }) => ({
      id: 2,
      trustStatus: data.trustStatus,
    }));
    try {
      await expect(
        authenticated(app.get(DeviceTrustService)).register(
          7,
          { deviceId: 'second', platform: 'android', model: 'Test' },
          { fingerprint: row.fingerprint, publicKey: 'pk' },
        ),
      ).resolves.toMatchObject({ trustStatus: 'UNVERIFIED' });
      expect(transaction).toHaveBeenCalledTimes(2);
    } finally {
      transaction.mockRestore();
    }
  });

  it('máy mới không tự động được tin cậy', async () => {
    const key = { fingerprint: row.fingerprint, publicKey: 'pk' };
    const device = {
      deviceId: 'old',
      platform: 'android' as const,
      model: 'Pixel',
    };
    devices.create.mockImplementation(({ data }) => ({
      id: 1,
      trustStatus: data.trustStatus,
    }));
    const service = authenticated(app.get(DeviceTrustService));
    await expect(service.register(7, device, key)).resolves.toMatchObject({
      trustStatus: 'UNVERIFIED',
    });
    devices.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    await expect(service.register(7, device, key)).resolves.toMatchObject({
      trustStatus: 'UNVERIFIED',
    });
  });

  it('review không mở chặn hoặc cấp quyền cho khóa đã bị thay thế', async () => {
    const service = authenticated(app.get(DeviceTrustService));
    const review = {
      userId: 7,
      sessionId: 2,
      reviewId: 'review',
      fingerprint: row.fingerprint,
    };
    devices.findUnique.mockResolvedValueOnce({
      ...row,
      trustStatus: 'BLOCKED',
    });
    await expect(service.trustFromReview(1, 42, review)).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      service.trustFromReview(1, 42, { ...review, fingerprint: 'bad' }),
    ).rejects.toMatchObject({ status: 409 });
    expect(devices.update).not.toHaveBeenCalled();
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
    const target = {
      ...row,
      id: 2,
      deviceId: 'new',
      fingerprint: 'b'.repeat(64),
    };
    devices.findMany.mockResolvedValue([target]);
    devices.update
      .mockResolvedValueOnce(row)
      .mockResolvedValueOnce({ ...target, trustStatus: 'TRUSTED' });
    const res = await request(app.getHttpServer())
      .post(url + '/1/replace')
      .send({ newDeviceId: ' new ' })
      .expect(201);
    expect(devices.findMany.mock.calls[0][0].where).toMatchObject({
      userId: 7,
      deviceId: 'new',
    });
    expect(devices.update.mock.calls[0][0].data.resetAt).toBeInstanceOf(Date);
    expect(res.body.data).toMatchObject({
      id: 2,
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
    expect(devices.update).toHaveBeenCalledTimes(1);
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
