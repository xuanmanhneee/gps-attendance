import { PrismaService } from '../../src/prisma/prisma.service';
import { actor } from '../security/actor';
import { PermissionsModule } from '../../src/permissions/permissions.module';
import { PrismaModule } from '../../src/prisma/prisma.module';
import { type ExecutionContext, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuditLogController } from '../../src/audit-log/audit-log.controller';
import { AuditLogService } from '../../src/audit-log/audit-log.service';
import { JwtAuthGuard } from '../../src/auth/guards/jwt-auth.guard';

describe('Phân quyền nhật ký', () => {
  it('lấy phạm vi từ quyền hiện hành, không nhận ownerId và role từ query', async () => {
    let grants: ReturnType<typeof actor>['grants'] = [
      { permission: 'audit.read', scope: 'own' },
    ];
    const list = jest.fn().mockResolvedValue({ items: [], hasMore: false });
    const mod = await Test.createTestingModule({
      imports: [PermissionsModule, PrismaModule],
      controllers: [AuditLogController],
      providers: [
        {
          provide: AuditLogService,
          useValue: new AuditLogService({ list } as never),
        },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({ sourceId: 1 })
      .overrideProvider(JwtAuthGuard)
      .useValue({
        canActivate(ctx: ExecutionContext) {
          ctx.switchToHttp().getRequest().user = actor(42, grants);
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
      await api.get('/v2/audit-logs?role=admin').expect(400);
      await api.get('/v2/audit-logs?ownerId=7&sessionId=2').expect(200);
      expect(list).toHaveBeenCalledWith({ sessionId: 2, page: 1 }, 42);
      grants = [{ permission: 'audit.read', scope: 'all' }];
      await api.get('/v2/audit-logs').expect(200);
      expect(list).toHaveBeenLastCalledWith({ page: 1 }, null);
      await api.get('/v2/audit-logs?page=-1').expect(400);
      grants = [];
      await api.get('/v2/audit-logs').expect(403);
      expect(list).toHaveBeenCalledTimes(2);
    } finally {
      await app.close();
    }
  });
});
