import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcryptjs';
import { PrismaClient, Role } from '@prisma/client';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is required to seed E2E fixtures');
}

const databaseName = new URL(databaseUrl).pathname.replace(/^\/+/, '');
if (databaseName !== 'gps_attendance_e2e') {
  throw new Error(
    `Refusing to seed E2E fixtures into unexpected database: ${databaseName}`,
  );
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: databaseUrl }),
});

const fixtures = [
  {
    code: 'CI-ADMIN',
    fullname: 'CI Admin',
    role: Role.admin,
    username: 'ci-admin',
  },
  {
    code: 'CI-ORGANIZER',
    fullname: 'CI Organizer',
    role: Role.organizer,
    username: 'ci-organizer',
  },
  {
    code: '2312686',
    fullname: 'CI Participant',
    role: Role.participant,
    username: 'ci-participant',
  },
];

async function seedE2EFixtures(): Promise<void> {
  const passwordHash = await bcrypt.hash('password123', 10);

  for (const fixture of fixtures) {
    const user = await prisma.user.upsert({
      where: { code: fixture.code },
      update: {
        fullname: fixture.fullname,
        role: fixture.role,
      },
      create: {
        code: fixture.code,
        fullname: fixture.fullname,
        role: fixture.role,
      },
    });

    await prisma.account.upsert({
      where: { userId: user.id },
      update: {
        username: fixture.username,
        passwordHash,
        status: 'active',
      },
      create: {
        userId: user.id,
        username: fixture.username,
        passwordHash,
      },
    });
  }
}

seedE2EFixtures()
  .catch((error: unknown) => {
    console.error('Failed to seed E2E fixtures:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
