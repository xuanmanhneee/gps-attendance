import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from './generated/client';
import { PrismaPg } from '@prisma/adapter-pg';

import { runtimeSource } from './runtime-source';
export function sourceAdapter(sourceId: number) {
  if (!Number.isSafeInteger(sourceId) || sourceId < 1)
    throw new Error('Invalid source');
  const url = new URL(process.env.DATABASE_URL!);
  const principal =
    sourceId === 1 ? 'gps_attendance_local' : 'gps_attendance_core';
  url.searchParams.set(
    'options',
    `-c role=${principal} -c gps.source_id=${sourceId}`,
  );
  return new PrismaPg({
    connectionString: url.toString(),
    max: readPoolMax(),
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
  });
}

const DEFAULT_DB_POOL_MAX = 15;

// Giới hạn số kết nối mỗi instance mở tới PostgreSQL. Khi chạy nhiều instance
// sau load balancer, tổng DB_POOL_MAX của các instance phải nhỏ hơn
// max_connections của Postgres, nếu không request sẽ lỗi khi tải tăng đột biến.
function readPoolMax(): number {
  const raw = process.env.DB_POOL_MAX;
  if (raw === undefined || raw === '') return DEFAULT_DB_POOL_MAX;

  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error('DB_POOL_MAX must be a positive integer');
  }
  return value;
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  readonly sourceId: number = runtimeSource();
  constructor() {
    super({ adapter: sourceAdapter(runtimeSource()) });
  }

  async onModuleInit() {
    await this.$connect();
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
