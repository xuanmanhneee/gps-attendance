// prisma-unit.repository.ts
import { Injectable } from '@nestjs/common';
import { PrismaService } from '#prisma/prisma.service';
import { ITransactionContext } from '#common/unit-of-work/unit-of-work.interface';
import { PrismaTransactionContext } from '#common/unit-of-work/prisma-transaction-context';
import IUnitRepository from '../../unit.repository';
import { Unit } from '../../unit.model';

@Injectable()
export class PrismaUnitRepository implements IUnitRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Lấy đúng client (tx nếu đang trong transaction, prisma gốc nếu không) */
  private client(ctx?: ITransactionContext) {
    if (ctx instanceof PrismaTransactionContext) {
      return ctx.tx;
    }
    return this.prisma;
  }

  async lockTree(ctx: ITransactionContext) {
    // Tuần tự hóa tạo và chuyển nhánh trước khi đọc cha, vẫn cho phép đọc cây.
    await this.client(ctx)
      .$executeRaw`LOCK TABLE "units" IN SHARE ROW EXCLUSIVE MODE`;
  }

  async setLevel(ids: number[], level: number, ctx: ITransactionContext) {
    await this.client(ctx).unit.updateMany({
      where: { id: { in: ids } },
      data: { level },
    });
  }

  findById(id: number, ctx?: ITransactionContext): Promise<Unit | null> {
    return this.client(ctx).unit.findUnique({ where: { id } });
  }

  findByIds(ids: number[], ctx?: ITransactionContext): Promise<Unit[]> {
    return this.client(ctx).unit.findMany({ where: { id: { in: ids } } });
  }

  findAll(ctx?: ITransactionContext): Promise<Unit[]> {
    return this.client(ctx).unit.findMany();
  }

  create(
    data: { name: string; parentId: number | null; level: number },
    ctx?: ITransactionContext,
  ): Promise<Unit> {
    return this.client(ctx).unit.create({ data });
  }

  update(
    id: number,
    data: { name?: string; parentId?: number | null; level?: number },
    ctx?: ITransactionContext,
  ): Promise<Unit> {
    return this.client(ctx).unit.update({ where: { id }, data });
  }

  async deletePreview(id: number, ctx?: ITransactionContext) {
    const db = this.client(ctx);
    // Khóa dòng trước khi đếm để không thể gán thêm người dùng trong lúc xóa.
    if (ctx)
      await db.$queryRaw`SELECT id FROM units WHERE id = ${id} FOR UPDATE`;
    const unit = await db.unit.findUnique({
      where: { id },
      select: { _count: { select: { children: true, users: true } } },
    });
    if (!unit) return null;
    return {
      ...unit._count,
      participants:
        this.prisma.sourceId === 1
          ? await db.user.count({
              where: {
                unitId: id,
                access: {
                  grants: {
                    array_contains: [
                      { permission: 'attendance.checkin', scope: 'own' },
                    ],
                  },
                },
              },
            })
          : 0,
    };
  }

  delete(id: number, ctx: ITransactionContext): Promise<void> {
    return this.client(ctx)
      .unit.delete({ where: { id } })
      .then(() => undefined);
  }
}
