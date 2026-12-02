import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UnitErrorCode } from '@gps-attendance/shared';

import IUnitRepository from './unit.repository';
import { CreateUnitInput, Unit, UpdateUnitInput } from './unit.model';
import { UNIT_REPOSITORY } from './unit.repository.token';
import { UnitForest } from './unit-tree.model';
import type {
  ITransactionContext,
  IUnitOfWork,
} from '../common/unit-of-work/unit-of-work.interface';
import { UNIT_OF_WORK } from '../common/unit-of-work/unit-of-work.token';

@Injectable()
export class UnitService {
  constructor(
    @Inject(UNIT_REPOSITORY)
    private readonly unitRepository: IUnitRepository,
    @Inject(UNIT_OF_WORK)
    private readonly unitOfWork: IUnitOfWork,
  ) {}

  findById(id: number): Promise<Unit | null> {
    return this.unitRepository.findById(id);
  }

  findByIds(ids: number[]): Promise<Unit[]> {
    return this.unitRepository.findByIds(ids);
  }

  findAll(): Promise<Unit[]> {
    return this.unitRepository.findAll();
  }

  /** Dựng cây từ toàn bộ Unit hiện có. */
  async getForest(): Promise<UnitForest> {
    const units = await this.findAll();
    return new UnitForest(units);
  }

  async create(input: CreateUnitInput): Promise<Unit> {
    let parentId: number | null = null;
    let level = 0;

    if (input.parentId !== undefined && input.parentId !== null) {
      const parent = await this.unitRepository.findById(input.parentId);

      if (!parent) {
        throw new NotFoundException({
          code: UnitErrorCode.PARENT_NOT_FOUND,
          message: 'Parent unit not found',
        });
      }

      parentId = parent.id;
      level = parent.level + 1;
    }

    return this.unitRepository.create({
      name: input.name,
      parentId,
      level,
    });
  }

  async update(id: number, input: UpdateUnitInput): Promise<Unit> {
    return this.unitOfWork.runInTransaction(async (ctx) => {
      const unit = await this.unitRepository.findById(id, ctx);

      if (!unit) {
        throw new NotFoundException({
          code: UnitErrorCode.NOT_FOUND,
          message: 'Unit not found',
        });
      }

      let level = unit.level;

      if (input.parentId !== undefined) {
        if (input.parentId === id) {
          throw new BadRequestException({
            code: UnitErrorCode.SELF_REFERENCE,
            message: 'Unit cannot be its own parent',
          });
        }

        if (input.parentId === null) {
          level = 0;
        } else {
          const parent = await this.unitRepository.findById(input.parentId, ctx);

          if (!parent) {
            throw new NotFoundException({
              code: UnitErrorCode.PARENT_NOT_FOUND,
              message: 'Parent unit not found',
            });
          }

          await this.assertNoCycle(id, input.parentId, ctx);
          level = parent.level + 1;
        }
      }

      const updated = await this.unitRepository.update(
        id,
        {
          ...(input.name !== undefined && { name: input.name }),
          ...(input.parentId !== undefined && { parentId: input.parentId }),
          level,
        },
        ctx,
      );
      const levelDelta = level - unit.level;

      if (levelDelta !== 0) {
        const units = await this.unitRepository.findAll(ctx);
        const descendants = this.findDescendants(units, id);
        await Promise.all(
          descendants.map((descendant) =>
            this.unitRepository.update(
              descendant.id,
              { level: descendant.level + levelDelta },
              ctx,
            ),
          ),
        );
      }

      return updated;
    });
  }

  private async assertNoCycle(
    movingId: number,
    candidateParentId: number,
    ctx: ITransactionContext,
  ): Promise<void> {
    let currentId: number | null = candidateParentId;
    const visited = new Set<number>();

    while (currentId !== null) {
      if (currentId === movingId) {
        throw new BadRequestException({
          code: UnitErrorCode.CYCLE_DETECTED,
          message: 'Cannot move a unit under one of its own descendants',
        });
      }

      if (visited.has(currentId)) {
        throw new ConflictException({
          code: UnitErrorCode.HIERARCHY_CORRUPTED,
          message: 'Existing unit hierarchy contains a cycle',
        });
      }

      visited.add(currentId);

      const current = await this.unitRepository.findById(currentId, ctx);
      currentId = current?.parentId ?? null;
    }
  }

  private findDescendants(units: Unit[], rootId: number): Unit[] {
    const childrenByParent = new Map<number, Unit[]>();
    for (const unit of units) {
      if (unit.parentId === null) continue;
      const children = childrenByParent.get(unit.parentId) ?? [];
      children.push(unit);
      childrenByParent.set(unit.parentId, children);
    }

    const descendants: Unit[] = [];
    const visited = new Set<number>([rootId]);
    const pending = [...(childrenByParent.get(rootId) ?? [])];

    while (pending.length > 0) {
      const descendant = pending.pop()!;
      if (visited.has(descendant.id)) {
        throw new ConflictException({
          code: UnitErrorCode.HIERARCHY_CORRUPTED,
          message: 'Existing unit hierarchy contains a cycle',
        });
      }

      visited.add(descendant.id);
      descendants.push(descendant);
      pending.push(...(childrenByParent.get(descendant.id) ?? []));
    }

    return descendants;
  }
}
