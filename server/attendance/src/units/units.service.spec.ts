import { BadRequestException } from '@nestjs/common';
import type { IUnitOfWork } from '../common/unit-of-work/unit-of-work.interface';
import type IUnitRepository from './unit.repository';
import type { Unit } from './unit.model';
import { UnitService } from './units.service';

const initialUnits: Unit[] = [
  { id: 1, name: 'Root A', parentId: null, level: 0 },
  { id: 2, name: 'Moving branch', parentId: 1, level: 1 },
  { id: 3, name: 'Child', parentId: 2, level: 2 },
  { id: 4, name: 'Grandchild', parentId: 3, level: 3 },
  { id: 5, name: 'Root B', parentId: null, level: 0 },
  { id: 6, name: 'Deep parent', parentId: 5, level: 1 },
  { id: 7, name: 'Target parent', parentId: 6, level: 2 },
];

const createService = (source = initialUnits) => {
  const units = new Map(source.map((unit) => [unit.id, { ...unit }]));
  const repository: IUnitRepository = {
    findById: async (id) => units.get(id) ?? null,
    findByIds: async (ids) =>
      ids.flatMap((id) => {
        const unit = units.get(id);
        return unit ? [unit] : [];
      }),
    findAll: async () => [...units.values()],
    create: async (data) => {
      const unit = { id: 99, ...data };
      units.set(unit.id, unit);
      return unit;
    },
    update: async (id, data) => {
      const current = units.get(id);
      if (!current) throw new Error('Unit not found');
      const updated = { ...current, ...data };
      units.set(id, updated);
      return updated;
    },
    delete: async (id) => {
      units.delete(id);
    },
  };
  const unitOfWork: IUnitOfWork = {
    runInTransaction: (work) => work({}),
  };

  return {
    service: new UnitService(repository, unitOfWork),
    units,
  };
};

describe('UnitService.update', () => {
  it('updates levels throughout a moved subtree in one transaction', async () => {
    const { service, units } = createService();

    await service.update(2, { parentId: 7 });

    expect(units.get(2)).toMatchObject({ parentId: 7, level: 3 });
    expect(units.get(3)?.level).toBe(4);
    expect(units.get(4)?.level).toBe(5);
  });

  it('rejects moving a unit below one of its descendants', async () => {
    const { service, units } = createService();

    await expect(service.update(2, { parentId: 4 })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(units.get(2)?.parentId).toBe(1);
    expect(units.get(3)?.level).toBe(2);
  });

  it('resets the complete subtree to root-relative levels when detached', async () => {
    const { service, units } = createService();

    await service.update(2, { parentId: null });

    expect(units.get(2)?.level).toBe(0);
    expect(units.get(3)?.level).toBe(1);
    expect(units.get(4)?.level).toBe(2);
  });
});
