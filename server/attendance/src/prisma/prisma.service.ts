import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    const rawPoolMax = process.env.DB_POOL_MAX;
    const poolMax =
      rawPoolMax === undefined || rawPoolMax === ''
        ? 15
        : Number(rawPoolMax);
    if (!Number.isSafeInteger(poolMax) || poolMax < 1) {
      throw new Error('DB_POOL_MAX must be a positive integer');
    }
    const adapter = new PrismaPg({
      connectionString: process.env.DATABASE_URL!,
      max: poolMax,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 30_000,
    });
    super({ adapter });
  }

  async onModuleInit() {
    await this.$connect();
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
