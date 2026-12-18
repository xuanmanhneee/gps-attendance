import { authenticated } from '../security/actor';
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
    const service = authenticated(
      new UnitService(repo, new PrismaUnitOfWork(db)),
    );
    const confirmation = 'xac-nhan';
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
      const sibling = await create(branch);
      const other = await create();
      await service.update(branch, { confirmation, parentId: root });
      expect((await repo.findById(sibling))?.level).toBe(2);
      await service.update(branch, {
        confirmation,
        parentId: other,
        name: 'Đổi nhánh',
      });
      expect((await repo.findById(branch))?.parentId).toBe(other);
      expect(await levels()).toEqual([1, 2, 3]);
      await service.update(branch, { confirmation, parentId: root });
      expect(await levels()).toEqual([1, 2, 3]);
      await expect(
        service.update(branch, { confirmation, parentId: leaf }),
      ).rejects.toThrow();
      const setLevel = repo.setLevel.bind(repo);
      jest
        .spyOn(repo, 'setLevel')
        .mockImplementationOnce(setLevel)
        .mockRejectedValueOnce(new Error('rollback'));
      await expect(
        service.update(branch, { confirmation, parentId: null }),
      ).rejects.toThrow('rollback');
      expect(await levels()).toEqual([1, 2, 3]);
      expect((await repo.findById(branch))?.parentId).toBe(root);
      await service.update(branch, { confirmation, parentId: null });
      expect(await levels()).toEqual([0, 1, 2]);
      await expect(
        service.update(branch, { confirmation, parentId: branch }),
      ).rejects.toThrow();
      await expect(
        service.update(branch, { confirmation, parentId: 2147483647 }),
      ).rejects.toThrow();
      const moves = await Promise.allSettled([
        service.update(root, { confirmation, parentId: branch }),
        service.update(branch, { confirmation, parentId: root }),
      ]);
      expect(moves.filter((move) => move.status === 'fulfilled')).toHaveLength(
        1,
      );
      const forest = await service.getForest();
      for (const id of ids) {
        const node = forest.find(id)!;
        expect(node.level).toBe(node.getAncestorPath().length - 1);
      }
    } finally {
      await db.unit.deleteMany({ where: { id: { in: ids } } });
      await db.$disconnect();
    }
  },
);
