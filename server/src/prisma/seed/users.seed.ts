import type { Prisma } from '#prisma/generated/client';

type UnitSeed = Awaited<ReturnType<typeof import('./units.seed').seedUnits>>;

export async function seedUsers(
  prisma: Prisma.TransactionClient,
  units: UnitSeed,
) {
  const admin = await prisma.user.create({
    data: {
      code: 'ADM0001',
      fullname: 'Nguyễn Minh Quân',
      unitId: units.adminUnit.id,
    },
  });

  const organizers = await prisma.user.createManyAndReturn({
    data: [
      {
        code: 'ORG0001',
        fullname: 'Trần Quốc Huy',
        unitId: units.cnttOrganizers.id,
      },
      {
        code: 'ORG0002',
        fullname: 'Phạm Thị Ngọc Anh',
        unitId: units.cnttOrganizers.id,
      },
      {
        code: 'ORG0003',
        fullname: 'Lê Hoàng Nam',
        unitId: units.suPhamOrganizers.id,
      },
    ],
  });

  const participants = await prisma.user.createManyAndReturn({
    data: [
      {
        code: 'PAR0001',
        fullname: 'Nguyễn Hoàng Long',
        unitId: units.classes.cnttK45A.id,
      },
      {
        code: 'PAR0002',
        fullname: 'Trần Minh Anh',
        unitId: units.classes.cnttK45A.id,
      },
      {
        code: 'PAR0003',
        fullname: 'Lê Quốc Bảo',
        unitId: units.classes.cnttK45B.id,
      },
      {
        code: 'PAR0004',
        fullname: 'Phạm Ngọc Hà',
        unitId: units.classes.cnttK45B.id,
      },
      {
        code: 'PAR0005',
        fullname: 'Võ Thành Đạt',
        unitId: units.classes.cnttK46A.id,
      },
      {
        code: 'PAR0006',
        fullname: 'Đặng Khánh Linh',
        unitId: units.classes.cnttK46A.id,
      },
      {
        code: 'PAR0007',
        fullname: 'Bùi Gia Huy',
        unitId: units.classes.cnttK46B.id,
      },
      {
        code: 'PAR0008',
        fullname: 'Hoàng Thùy Dương',
        unitId: units.classes.cnttK46B.id,
      },
      {
        code: 'PAR0009',
        fullname: 'Đỗ Minh Khang',
        unitId: units.classes.suPhamK45A.id,
      },
      {
        code: 'PAR0010',
        fullname: 'Nguyễn Phương Thảo',
        unitId: units.classes.suPhamK45B.id,
      },
    ],
  });

  return {
    admin,
    organizers,
    participants,
  };
}
