import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { InstrumentedPgPool, registerPostgresPool } from './postgres-pool';
import {
  createPostgresPoolConfig,
  parsePostgresPoolMax,
} from './postgres-pool.config';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly unregisterPool: () => void;

  constructor(configService: ConfigService) {
    const poolMax = parsePostgresPoolMax(
      configService.get<string>('DB_POOL_MAX'),
    );
    const role = configService.get<string>('APP_ROLE') ?? 'api';
    const pool = new InstrumentedPgPool(
      createPostgresPoolConfig(
        configService.getOrThrow<string>('DATABASE_URL'),
        poolMax,
        `gps-attendance-${role}-common`,
      ),
    );
    const unregisterPool = registerPostgresPool('common', pool);
    super({
      adapter: new PrismaPg(pool, { disposeExternalPool: true }),
    });
    this.unregisterPool = unregisterPool;
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.$disconnect();
    } finally {
      this.unregisterPool();
    }
  }
}
