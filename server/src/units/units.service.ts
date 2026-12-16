import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  UnitErrorCode,
  UNIT_ACTION_CONFIRMATION,
} from '@gps-attendance/shared';

import type {
  IUnitOfWork,
  ITransactionContext,
} from '#common/unit-of-work/unit-of-work.interface';
import { UNIT_OF_WORK } from '#common/unit-of-work/unit-of-work.token';
import type IUnitRepository from './unit.repository';
import { CreateUnitInput, Unit, UpdateUnitInput } from './unit.model';
import { UNIT_REPOSITORY } from './unit.repository.token';
import { UnitForest } from './unit-tree.model';

function requireConfirmation(value?: string) {
  if (value?.trim() !== UNIT_ACTION_CONFIRMATION)
    throw new BadRequestException({
      code: UnitErrorCode.INVALID_CONFIRMATION,
      message: 'Invalid unit action confirmation',
    });
}

const parentNotFound = () =>
  new NotFoundException({
    code: UnitErrorCode.PARENT_NOT_FOUND,
    message: 'Parent unit not found',
  });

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

  findByExternalCode(code: string): Promise<Unit | null> {
    return this.unitRepository.findByExternalCode(code);
  }

  findAll(): Promise<Unit[]> {
    return this.unitRepository.findAll();
  }

  /** Dựng cây từ toàn bộ Unit hiện có. */
  async getForest(ctx?: ITransactionContext): Promise<UnitForest> {
    const forest = new UnitForest(await this.unitRepository.findAll(ctx));
    if (
      forest.trees.reduce((total, tree) => total + tree.size, 0) !== forest.size
    ) {
      throw new ConflictException({
        code: UnitErrorCode.HIERARCHY_CORRUPTED,
        message: 'Existing unit hierarchy contains a cycle',
      });
    }
    return forest;
  }

  async deletePreview(id: number, ctx?: ITransactionContext) {
    const preview = await this.unitRepository.deletePreview(id, ctx);
    if (!preview)
      throw new NotFoundException({
        code: UnitErrorCode.NOT_FOUND,
        message: 'Unit not found',
      });
    return preview;
  }

  async delete(id: number, confirmation: string) {
    requireConfirmation(confirmation);
    return this.uow.runInTransaction(async (ctx) => {
      await this.unitRepository.lockTree(ctx);
      const { children, users } = await this.deletePreview(id, ctx);
      if (children)
        throw new ConflictException({
          code: UnitErrorCode.HAS_CHILDREN,
          message: 'Unit has child units',
        });
      if (users)
        throw new ConflictException({
          code: UnitErrorCode.HAS_USERS,
          message: 'Unit has assigned users',
        });
      await this.unitRepository.delete(id, ctx);
      return { id };
    });
  }

  async create(input: CreateUnitInput): Promise<Unit> {
    return this.uow.runInTransaction(async (ctx) => {
      await this.unitRepository.lockTree(ctx);
      const parentId = input.parentId ?? null;
      const parent =
        parentId === null
          ? null
          : await this.unitRepository.findById(parentId, ctx);
      if (parentId !== null && !parent) throw parentNotFound();
      return this.unitRepository.create(
        { externalCode: input.externalCode, name: input.name, parentId, level: parent ? parent.level + 1 : 0 },
        ctx,
      );
    });
  }

  async update(id: number, input: UpdateUnitInput): Promise<Unit> {
    return this.uow.runInTransaction(async (ctx) => {
      await this.unitRepository.lockTree(ctx);
      const forest = await this.getForest(ctx);
      const unit = forest.find(id);
      if (!unit)
        throw new NotFoundException({
          code: UnitErrorCode.NOT_FOUND,
          message: 'Unit not found',
        });
      if (input.parentId === undefined || input.parentId === unit.parentId) {
        if (input.name === undefined && input.externalCode === undefined)
          return {
            id,
            name: unit.name,
            externalCode: unit.externalCode,
            parentId: unit.parentId,
            level: unit.level,
          };
        return this.unitRepository.update(id, { name: input.name, externalCode: input.externalCode }, ctx);
      }

      requireConfirmation(input.confirmation);
      const parentId = input.parentId;
      if (parentId === id)
        throw new BadRequestException({
          code: UnitErrorCode.SELF_REFERENCE,
          message: 'Unit cannot be its own parent',
        });
      const parent = parentId === null ? null : forest.find(parentId);
      if (parentId !== null && !parent) throw parentNotFound();
      if (parent && unit.isAncestorOf(parent))
        throw new BadRequestException({
          code: UnitErrorCode.CYCLE_DETECTED,
          message: 'Cannot move a unit under one of its own descendants',
        });

      let level = parent ? parent.level + 1 : 0;
      const updated = await this.unitRepository.update(
        id,
        { name: input.name, externalCode: input.externalCode, parentId, level },
        ctx,
      );
      // Ghi gộp theo từng cấp để nhánh rộng không cần một truy vấn cho mỗi nút.
      let children = unit.children;
      while (children.length) {
        level++;
        const ids = children
          .filter((child) => child.level !== level)
          .map((child) => child.id);
        if (ids.length) await this.unitRepository.setLevel(ids, level, ctx);
        children = children.flatMap((child) => child.children);
      }
      return updated;
    });
  }
}
