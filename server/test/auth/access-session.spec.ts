import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/prisma/generated/client';
import { PrismaService } from '../../src/prisma/prisma.service';
import { PrismaAccountRepository } from '../../src/account/infra/prisma/prisma-account.repository';

const fixture = process.env.POSTGRES_RECOVERY_TEST_URL;
const integration =
  fixture && fixture === process.env.DATABASE_URL ? it : it.skip;

integration('cùng sid thấy ngay thay đổi grant và khóa tài khoản', async () => {
  const owner = new PrismaClient({
    adapter: new PrismaPg({ connectionString: fixture }),
  });
  const db = new PrismaService();
  const repo = new PrismaAccountRepository(db);
  const code = randomUUID();
  const grant = {
    permission: 'session.read',
    scope: 'assigned',
    sessionId: 'S01',
  };
  const unit = await db.unit.create({ data: { level: 0, name: code } });
  try {
    const user = await db.user.create({
      data: {
        unitId: unit.id,
        code,
        fullname: code,
      },
    });
    await owner.role.create({
      data: {
        id: code,
        name: code,
        permissions: ['dashboard.login'],
        grants: [grant],
      },
    });
    const account = await db.account.create({
      data: {
        username: code,
        passwordHash: 'unused',
        userId: user.id,
        memberships: { create: { roleId: code } },
        refreshSessions: {
          create: {
            tokenHash: code,
            expiresAt: new Date(Date.now() + 60000),
            audience: 'dashboard.login',
          },
        },
      },
      include: { refreshSessions: true },
    });
    const sid = account.refreshSessions[0].id;
    const current = () => repo.findActiveUsers([sid]);
    expect(await current()).toMatchObject([
      { userId: user.id, sourceId: 1, subject: code, grants: [grant] },
    ]);
    await owner.role.update({
      where: { id: code },
      data: { grants: [] },
    });
    expect(await current()).toMatchObject([{ userId: user.id, grants: [] }]);
    await db.account.update({
      where: { id: account.id },
      data: { status: 'locked' },
    });
    expect(await current()).toEqual([]);
  } finally {
    await db.account.deleteMany({ where: { username: code } });
    await owner.role.deleteMany({ where: { id: code } });
    await db.user.deleteMany({ where: { unitId: unit.id } });
    await db.unit.delete({ where: { id: unit.id } });
    await Promise.all([db.$disconnect(), owner.$disconnect()]);
  }
});
