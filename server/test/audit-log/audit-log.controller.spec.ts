import { type ExecutionContext, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuditLogController } from '../../src/audit-log/audit-log.controller';
import { AuditLogService } from '../../src/audit-log/audit-log.service';
import { JwtAuthGuard } from '../../src/auth/guards/jwt-auth.guard';

describe('Phân quyền nhật ký', () => {
  it('chỉ lấy phạm vi từ JWT, không nhận ownerId và role từ query', async () => {
    let role = 'organizer';
    const list = jest.fn().mockResolvedValue({ items: [], hasMore: false });
    const mod = await Test.createTestingModule({
      controllers: [AuditLogController],
      providers: [{ provide: AuditLogService, useValue: { list } }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate(ctx: ExecutionContext) {
          ctx.switchToHttp().getRequest().user = { role, userId: 42 };
          return true;
        },
      })
      .compile();
    const app = mod.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true }),
    );
    await app.init();
    try {
      const api = request(app.getHttpServer());
      await api
        .get('/v0/audit-logs?role=admin&ownerId=7&sessionId=2')
        .expect(200);
      expect(list).toHaveBeenCalledWith({ sessionId: 2, page: 1 }, 42);
      role = 'admin';
      await api.get('/v0/audit-logs').expect(200);
      expect(list).toHaveBeenLastCalledWith({ page: 1 }, null);
      await api.get('/v0/audit-logs?page=-1').expect(400);
      role = 'participant';
      await api.get('/v0/audit-logs').expect(403);
      expect(list).toHaveBeenCalledTimes(2);
    } finally {
      await app.close();
    }
  });
});
