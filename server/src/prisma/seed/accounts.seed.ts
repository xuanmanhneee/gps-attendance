import { demoAccess } from './demo-access';
import bcrypt from 'bcrypt';
import type { Prisma } from '#prisma/generated/client';

type UserSeed = Awaited<ReturnType<typeof import('./users.seed').seedUsers>>;

export async function seedAccounts(
  prisma: Prisma.TransactionClient,
  users: UserSeed,
) {
  for (const [prefix, members] of [
    ['admin', [users.admin]],
    ['organizer', users.organizers],
    ['participant', users.participants],
  ] as const) {
    for (const user of members) {
      const username = prefix + user.code.slice(-2);
      await prisma.userPermission.create({
        data: { userId: user.id, ...demoAccess[prefix] },
      });
      await prisma.account.create({
        data: {
          username,
          passwordHash: await bcrypt.hash(username, 10),
          userId: user.id,
        },
      });
    }
  }
}
