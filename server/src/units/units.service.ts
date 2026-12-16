import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UnitErrorCode } from '@gps-attendance/shared';

import type { IUnitOfWork } from '#common/unit-of-work/unit-of-work.interface';
import { UNIT_OF_WORK } from '#common/unit-of-work/unit-of-work.token';
import type IUnitRepository from './unit.repository';
import { CreateUnitInput, Unit, UpdateUnitInput } from './unit.model';
import { UNIT_REPOSITORY } from './unit.repository.token';
import { UnitForest } from './unit-tree.model';

@Injectable()
export class UnitService {
  constructor(
    @Inject(UNIT_REPOSITORY)
    private readonly unitRepository: IUnitRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: IUnitOfWork,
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
    return this.uow.runInTransaction(async (ctx) => {
      const forest = new UnitForest(await this.unitRepository.findAll(ctx));
      const unit = forest.find(id);
      if (!unit) {
        throw new NotFoundException({
          code: UnitErrorCode.NOT_FOUND,
          message: 'Unit not found',
        });
      }

      let level = unit.level;

      if (input.parentId !== undefined) {
        if (input.parentId === null) {
          level = 0;
        } else {
          if (input.parentId === id) {
            throw new BadRequestException({
              code: UnitErrorCode.SELF_REFERENCE,
              message: 'Unit cannot be its own parent',
            });
          }

          const parent = forest.find(input.parentId);

          if (!parent) {
            throw new NotFoundException({
              code: UnitErrorCode.PARENT_NOT_FOUND,
              message: 'Parent unit not found',
            });
          }

          this.assertNoCycle(id, input.parentId, forest);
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
      if (input.parentId !== undefined && unit.parentId !== input.parentId) {
        unit.level = level;
        const queue = [...unit.children];
        for (const child of queue) {
          child.level = child.parent!.level + 1;
          await this.unitRepository.update(
            child.id,
            { level: child.level },
            ctx,
          );
          queue.push(...child.children);
        }
      }
      return updated;
    });
  }

  private assertNoCycle(
    movingId: number,
    candidateParentId: number,
    forest: UnitForest,
  ): void {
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

      const current = forest.find(currentId);
      currentId = current?.parentId ?? null;
    }
  }
}
