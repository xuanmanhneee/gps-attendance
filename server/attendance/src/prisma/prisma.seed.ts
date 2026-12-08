import 'dotenv/config';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import {
  createPostgresPoolConfig,
  parsePostgresPoolMax,
} from '../common/database/postgres-pool.config';

import { seedUsers } from './seed/users.seed';
import { seedAccounts } from './seed/accounts.seed';
import { seedTags } from './seed/tags.seed';
import { seedUnits } from './seed/units.seed';

const databaseUrl = process.env['DATABASE_URL'];
if (!databaseUrl) throw new Error('DATABASE_URL is required');

const adapter = new PrismaPg(
  createPostgresPoolConfig(
    databaseUrl,
    parsePostgresPoolMax(
      process.env.PERF_DB_POOL_TOOL_MAX,
      'PERF_DB_POOL_TOOL_MAX',
      1,
    ),
    'gps-attendance-seed',
  ),
);

const prisma = new PrismaClient({
  adapter,
});

async function main() {
  const units = await seedUnits(prisma);

  const users = await seedUsers(prisma, units);

  await seedAccounts(prisma, users);

  await seedTags(prisma, users);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
