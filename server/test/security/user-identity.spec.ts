import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../src/prisma/prisma.service';

const fixture = process.env.POSTGRES_RECOVERY_TEST_URL;
const integration =
  fixture && fixture === process.env.DATABASE_URL ? it : it.skip;
integration(
  'Mã duy nhất toàn hệ thống, quyền dùng ID độc lập với tài khoản',
  async () => {
    const db = new PrismaService();
    const code = randomUUID();
    const unit = await db.unit.create({ data: { name: code, level: 0 } });
    try {
      const data = { code, fullname: code, unitId: unit.id };
      const user = await db.user.create({ data });
      await expect(db.user.create({ data })).rejects.toMatchObject({
        code: 'P2002',
      });
      const grants = [{ permission: 'user.read', scope: 'own' }];
      await db.userPermission.create({ data: { userId: user.id, grants } });
      expect(
        await db.user.findUnique({
          where: { code },
          select: { id: true, access: { select: { grants: true } } },
        }),
      ).toEqual({ id: user.id, access: { grants } });
      expect(await db.account.count({ where: { userId: user.id } })).toBe(0);
    } finally {
      await db.user.deleteMany({ where: { unitId: unit.id } });
      await db.unit.delete({ where: { id: unit.id } });
      await db.$disconnect();
    }
  },
);
