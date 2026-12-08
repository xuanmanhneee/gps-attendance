import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  InstrumentedPgPool,
  registerPostgresPool,
} from '../common/database/postgres-pool';
import {
  createPostgresPoolConfig,
  parsePostgresPoolMax,
} from '../common/database/postgres-pool.config';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly unregisterPool: () => void;

  constructor() {
    const poolMax = parsePostgresPoolMax(process.env.DB_POOL_MAX);
    const role = process.env.APP_ROLE ?? 'api';
    const pool = new InstrumentedPgPool(
      createPostgresPoolConfig(
        process.env.DATABASE_URL!,
        poolMax,
        `gps-attendance-${role}-prisma`,
      ),
    );
    const unregisterPool = registerPostgresPool('prisma', pool);
    super({
      adapter: new PrismaPg(pool, { disposeExternalPool: true }),
    });
    this.unregisterPool = unregisterPool;
  }

  async onModuleInit() {
    await this.$connect();
  }
  async onModuleDestroy() {
    try {
      await this.$disconnect();
    } finally {
      this.unregisterPool();
    }
  }
}
