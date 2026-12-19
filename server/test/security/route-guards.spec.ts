import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import 'reflect-metadata';
import { GUARDS_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/prisma/prisma.service';
import { POLICY } from '../../src/permissions/policy';
import { PermissionGuard } from '../../src/permissions/permission.guard';
import { LocalAuthGuard } from '../../src/auth/guards/local-auth.guard';
import type { ExecutionContext } from '@nestjs/common';
it('rà toàn bộ controller đã đăng ký và chặn route chưa khai báo', async () => {
  process.env.JWT_SECRET ??= 'permission-test-secret';
  const app = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue({ sourceId: 1 })
    .overrideProvider('REDIS')
    .useValue({ quit: async () => {} })
    .compile();
  try {
    const doc = SwaggerModule.createDocument(
      app.createNestApplication(),
      new DocumentBuilder().build(),
    );
    const routes = Object.entries(doc.paths).flatMap(([path, ops]) =>
      Object.keys(ops ?? {}).map(
        (method) =>
          method.toUpperCase() + ' ' + path.replace(/\{(\w+)\}/g, ':$1'),
      ),
    );
    const baseline = readFileSync(
      resolve(__dirname, '../../../plans/perm-00-http.md'),
      'utf8',
    );
    const previous = [
      ...baseline.matchAll(/^\| \d{2} \| \x60([^\x60]+)\x60/gm),
    ].map((m) =>
      m[1]
        .replace(/\/v[01]\//, '/v2/')
        .replace(' /tags', ' /v2/tags')
        .replace(' /units', ' /v2/units'),
    );
    expect(previous).toHaveLength(84);
    expect(routes.sort()).toEqual(
      [
        ...previous,
        'GET /v2/permissions',
        'GET /v2/admin/auth/access',
        'GET /v2/admin/permissions',
        'PUT /v2/admin/permissions/:user',
        'PUT /v2/admin/permissions/assignments/:session/:user',
        'GET /v2/integration/users/:code/permissions',
        'PUT /v2/integration/users/:code/permissions',
      ].sort(),
    );
    const open: string[] = [];
    const login: string[] = [];
    let count = 0;
    for (const m of app.get(ModulesContainer).values())
      for (const { metatype } of m.controllers.values()) {
        if (!metatype) continue;
        for (const method of Object.getOwnPropertyNames(metatype.prototype)) {
          const fn = metatype.prototype[method];
          if (!Reflect.hasMetadata(METHOD_METADATA, fn)) continue;
          count++;
          const policy = Reflect.getMetadata(POLICY, fn);
          expect({
            handler: metatype.name + '.' + method,
            action: policy?.action,
          }).toMatchObject({ action: expect.any(String) });
          if (policy.action === 'public')
            open.push(metatype.name + '.' + method);
          if (policy.action === 'authenticated')
            login.push(metatype.name + '.' + method);
          if (method === 'login')
            expect(Reflect.getMetadata(GUARDS_METADATA, fn)).toContain(
              LocalAuthGuard,
            );
        }
      }
    expect(count).toBeGreaterThanOrEqual(73);
    expect(open.sort()).toEqual(
      [
        'AppController.getHello',
        'HealthController.check',
        ...['AdminAuthController', 'UserAuthController'].flatMap((c) =>
          ['login', 'logout', 'refresh'].map((k) => c + '.' + k),
        ),
      ].sort(),
    );
    expect(login).toEqual(['PermissionsController.catalog']);
    await expect(
      new PermissionGuard({} as never, {} as never).canActivate({
        getHandler: () => () => null,
      } as unknown as ExecutionContext),
    ).rejects.toMatchObject({ status: 403 });
  } finally {
    await app.close();
  }
});
it('từ chối username không hợp lệ trước khi gọi Passport', async () => {
  const context = {
    switchToHttp: () => ({
      getRequest: () => ({ body: { username: 42, password: 'test' } }),
    }),
  } as unknown as ExecutionContext;
  await expect(new LocalAuthGuard().canActivate(context)).rejects.toMatchObject(
    {
      status: 400,
    },
  );
});
