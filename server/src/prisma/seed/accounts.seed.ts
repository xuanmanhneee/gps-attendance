import { defaultRoles } from '../../roles/permissions';
import bcrypt from 'bcrypt';
import type { Prisma } from '#prisma/generated/client';

type UserSeed = Awaited<ReturnType<typeof import('./users.seed').seedUsers>>;

export async function seedAccounts(
  prisma: Prisma.TransactionClient,
  users: UserSeed,
) {
  await prisma.role.createMany({ data: defaultRoles, skipDuplicates: true });
  for (const [prefix, members] of [
    ['admin', [users.admin]],
    ['organizer', users.organizers],
    ['participant', users.participants],
  ] as const) {
    for (const user of members) {
      const username = prefix + user.code.slice(-2);
      await prisma.account.create({
        data: {
          username,
          memberships: { create: { roleId: prefix } },
          passwordHash: await bcrypt.hash(username, 10),
          userId: user.id,
        },
      });
    }
  }
}
