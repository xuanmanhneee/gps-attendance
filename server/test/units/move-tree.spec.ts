import { UnitService } from '../../src/units/units.service';
import { PrismaUnitRepository } from '../../src/units/infra/prisma/prisma-unit.repository';
import { PrismaUnitOfWork } from '../../src/common/unit-of-work/prisma-unit-of-work';
import { PrismaService } from '../../src/prisma/prisma.service';

const integration = process.env.POSTGRES_RECOVERY_TEST_URL ? it : it.skip;
integration(
  'đổi cấp toàn nhánh, chặn chu trình và rollback nếu cập nhật con lỗi',
  async () => {
    const url = process.env.DATABASE_URL;
    process.env.DATABASE_URL = process.env.POSTGRES_RECOVERY_TEST_URL;
    const db = new PrismaService();
    if (url) process.env.DATABASE_URL = url;
    else delete process.env.DATABASE_URL;
    const repo = new PrismaUnitRepository(db);
    const service = new UnitService(repo, new PrismaUnitOfWork(db));
    const ids: number[] = [];
    const create = async (parentId?: number) => {
      const unit = await service.create({ name: 'Kiểm thử', parentId });
      ids.push(unit.id);
      return unit.id;
    };
    try {
      const root = await create(),
        branch = await create(),
        child = await create(branch),
        leaf = await create(child);
      const levels = async () =>
        Promise.all(
          [branch, child, leaf].map(
            async (id) => (await repo.findById(id))?.level,
          ),
        );
      await service.update(branch, { parentId: root });
      expect(await levels()).toEqual([1, 2, 3]);
      await expect(
        service.update(branch, { parentId: leaf }),
      ).rejects.toThrow();
      const update = repo.update.bind(repo);
      jest
        .spyOn(repo, 'update')
        .mockImplementationOnce(update)
        .mockRejectedValueOnce(new Error('rollback'));
      await expect(service.update(branch, { parentId: null })).rejects.toThrow(
        'rollback',
      );
      expect(await levels()).toEqual([1, 2, 3]);
      expect((await repo.findById(branch))?.parentId).toBe(root);
      await service.update(branch, { parentId: null });
      expect(await levels()).toEqual([0, 1, 2]);
    } finally {
      await db.unit.deleteMany({ where: { id: { in: ids } } });
      await db.$disconnect();
    }
  },
);
