import { Injectable } from '@nestjs/common';
import { PrismaService } from '#prisma/prisma.service';
import type { Prisma } from '#prisma/generated/client';
import { hidden, type SessionScope } from './policy';
import type { PermissionRepository } from './permission.repository';
export function visibleSessions(
  s: SessionScope,
): Prisma.AttendanceSessionWhereInput {
  if (s.all) return {};
  return {
    OR: [
      ...(s.own ? [{ createdBy: s.userId }] : []),
      ...(s.units.length ? [{ unit: { externalId: { in: s.units } } }] : []),
      ...(s.assigned.length
        ? [
            {
              externalId: { in: s.assigned },
              assignments: {
                some: {
                  userId: s.userId,
                  OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
                },
              },
            },
          ]
        : []),
    ],
  };
}
@Injectable()
export class PrismaPermissionRepository implements PermissionRepository {
  constructor(private readonly db: PrismaService) {}
  get sourceId() {
    return this.db.sourceId;
  }
  async checkUser(id: number, units?: number[] | null) {
    if (
      !(await this.db.user.findFirst({
        where: {
          id,
          active: true,
          ...(units ? { unitId: { in: units } } : {}),
        },
        select: { id: true },
      }))
    )
      hidden();
  }
  async units(externalIds: string[]) {
    return (
      await this.db.unit.findMany({
        where: { externalId: { in: externalIds } },
        select: { id: true },
      })
    ).map((u) => u.id);
  }
  async visible(id: number, scope: SessionScope) {
    return !!(await this.db.attendanceSession.findFirst({
      where: { id, ...visibleSessions(scope) },
      select: { id: true },
    }));
  }
  // Giữ khóa phân công tới khi Lua hoàn tất để thu hồi không chen giữa kiểm tra và ghi.
  lockAssignment<T>(
    sessionId: number,
    userId: number,
    targets: string[][],
    work: () => Promise<T>,
  ) {
    return this.db.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<
        { external_id: string }[]
      >`SELECT s.external_id FROM session_assignments a JOIN attendance_sessions s ON s.id=a.session_id WHERE a.session_id=${sessionId} AND a.user_id=${userId} AND (a.expires_at IS NULL OR a.expires_at>clock_timestamp()) FOR SHARE OF a`;
      if (!row || !targets.every((t) => t.includes(row.external_id))) hidden();
      return work();
    });
  }
}
