// unit.repository.ts
import type { UnitDeletePreview } from '@gps-attendance/shared';
import { Unit } from './unit.model';
import { ITransactionContext } from '#common/unit-of-work/unit-of-work.interface';

interface IUnitRepository {
  lockTree(ctx: ITransactionContext): Promise<void>;
  setLevel(
    ids: number[],
    level: number,
    ctx: ITransactionContext,
  ): Promise<void>;
  findById(id: number, ctx?: ITransactionContext): Promise<Unit | null>;
  findByIds(ids: number[], ctx?: ITransactionContext): Promise<Unit[]>;
  findByExternalCode(
    code: string,
    ctx?: ITransactionContext,
  ): Promise<Unit | null>;
  findAll(ctx?: ITransactionContext): Promise<Unit[]>;

  create(
    data: {
      name: string;
      parentId: number | null;
      level: number;
      externalCode?: string | null;
    },
    ctx?: ITransactionContext,
  ): Promise<Unit>;

  update(
    id: number,
    data: {
      name?: string;
      parentId?: number | null;
      level?: number;
      externalCode?: string | null;
    },
    ctx?: ITransactionContext,
  ): Promise<Unit>;

  deletePreview(
    id: number,
    ctx?: ITransactionContext,
  ): Promise<UnitDeletePreview | null>;
  delete(id: number, ctx: ITransactionContext): Promise<void>;
}

export default IUnitRepository;
