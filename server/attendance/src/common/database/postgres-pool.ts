import { performance } from 'node:perf_hooks';
import { Pool } from 'pg';
import type { PoolClient, PoolConfig } from 'pg';

export class InstrumentedPgPool extends Pool {
  private readonly maxConnections: number;
  private readonly acquisitionWaitSamples: number[] = [];

  constructor(config: PoolConfig) {
    super(config);
    this.maxConnections = config.max ?? 10;
  }

  override connect(): Promise<PoolClient>;
  override connect(callback: Parameters<Pool['connect']>[0]): void;
  override connect(
    callback?: Parameters<Pool['connect']>[0],
  ): Promise<PoolClient> | void {
    const startedAt = performance.now();
    const waited =
      this.waitingCount > 0 ||
      (this.totalCount >= this.maxConnections && this.idleCount === 0);

    if (callback) {
      return super.connect((error, client, release) => {
        this.recordAcquisitionWait(startedAt, waited);
        callback(error, client, release);
      });
    }

    return super.connect().then(
      (client) => {
        this.recordAcquisitionWait(startedAt, waited);
        return client;
      },
      (error: unknown) => {
        this.recordAcquisitionWait(startedAt, waited);
        throw error;
      },
    );
  }

  takeAcquisitionWaitSamples(): number[] {
    return this.acquisitionWaitSamples.splice(0);
  }

  private recordAcquisitionWait(startedAt: number, waited: boolean): void {
    if (waited) {
      this.acquisitionWaitSamples.push((performance.now() - startedAt) / 1000);
    }
  }
}

export type RegisteredPgPool = {
  name: string;
  pool: InstrumentedPgPool;
};

const registeredPools = new Set<RegisteredPgPool>();

export function registerPostgresPool(
  name: string,
  pool: InstrumentedPgPool,
): () => void {
  const registration = { name, pool };
  registeredPools.add(registration);
  return () => registeredPools.delete(registration);
}

export function getRegisteredPostgresPools(): RegisteredPgPool[] {
  return [...registeredPools];
}
