import { UnitForest } from '../units/unit-tree.model';
import { UnitService } from '../units/units.service';
import { TagService } from '../tags/tag.service';
import { UsersService } from './users.service';
import { UserFilterService } from './user-filter.service';
import type { User } from './user.model';

const users: User[] = [
  {
    id: 1,
    code: 'P1',
    role: 'participant',
    unitId: 10,
    fullname: 'Parent user',
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: 2,
    code: 'P2',
    role: 'participant',
    unitId: 20,
    fullname: 'Intermediate user',
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: 3,
    code: 'P3',
    role: 'participant',
    unitId: 30,
    fullname: 'Leaf user',
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: 4,
    code: 'O1',
    role: 'organizer',
    unitId: 30,
    fullname: 'Organizer',
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: 5,
    code: 'P5',
    role: 'participant',
    unitId: 40,
    fullname: 'Course roster user',
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

describe('UserFilterService', () => {
  const createService = () => {
    const usersService = {
      findAll: jest.fn().mockResolvedValue(users),
      findByIds: jest.fn().mockImplementation(async (ids: number[]) =>
        users.filter((user) => ids.includes(user.id)),
      ),
      findByUnitIds: jest.fn().mockImplementation(async (ids: number[]) =>
        users.filter((user) => user.unitId !== null && ids.includes(user.unitId)),
      ),
      findByCode: jest.fn().mockImplementation(async (code: string) =>
        users.find((user) => user.code === code),
      ),
    };
    const forest = new UnitForest([
      { id: 10, name: 'Parent', parentId: null, level: 0 },
      { id: 20, name: 'Intermediate', parentId: 10, level: 1 },
      { id: 30, name: 'Leaf', parentId: 20, level: 2 },
      { id: 40, name: 'Other', parentId: null, level: 0 },
    ]);
    const tagService = { findUserIdsByTag: jest.fn() };
    const unitService = { getForest: jest.fn().mockResolvedValue(forest) };
    const service = new UserFilterService(
      usersService as unknown as UsersService,
      tagService as unknown as TagService,
      unitService as unknown as UnitService,
    );

    return { service, usersService };
  };

  it('includes users assigned to parent and intermediate units, not only leaves', async () => {
    const { service } = createService();

    await expect(
      service.resolveUserIds({ unitFilter: { include: [10], exclude: [] } }),
    ).resolves.toEqual([1, 2, 3]);
  });

  it('unions course-roster users with criteria, applies excludes, and keeps participants only', async () => {
    const { service } = createService();

    await expect(
      service.resolveUserIds(
        { unitFilter: { include: [10], exclude: [20] } },
        [5, 4],
      ),
    ).resolves.toEqual([5, 1]);
  });
});
