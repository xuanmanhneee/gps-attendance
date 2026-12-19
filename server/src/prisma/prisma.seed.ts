import 'dotenv/config';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '#prisma/generated/client';

import { seedUsers } from './seed/users.seed';
import { seedAccounts } from './seed/accounts.seed';
import { seedTags } from './seed/tags.seed';
import { seedUnits } from './seed/units.seed';

const adapter = new PrismaPg({
  connectionString: process.env['DATABASE_URL'],
});

const prisma = new PrismaClient({
  adapter,
});

async function main() {
  await prisma.$transaction(
    async (tx) => {
      if (await tx.account.findUnique({ where: { username: 'admin01' } }))
        return;
      const units = await seedUnits(tx);
      const users = await seedUsers(tx, units);
      await seedAccounts(tx, users);
      await seedTags(tx, users);
    },
    { timeout: 30000 },
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
