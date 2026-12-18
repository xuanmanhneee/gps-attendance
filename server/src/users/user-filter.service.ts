import {
  sessionProjection,
  authorize,
  unitScope,
  rejectGrants,
} from '../permissions/policy';
// users/user-filter.service.ts

import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  AttendanceSessionErrorCode,
  type UserFilterCriteria,
} from '@gps-attendance/shared';

import type { IUserRepository } from '#user/user.repository';
import { USER_REPOSITORY } from '#user/user.repository.token';
import { TAG_REPOSITORY } from '../tags/tag.repository.token';
import type { ITagRepository } from '../tags/tag.repository';
import { UNIT_REPOSITORY } from '#units/unit.repository.token';
import type IUnitRepository from '#units/unit.repository';
import { UnitForest } from '#units/unit-tree.model';

@Injectable()
export class UserFilterService {
  constructor(
    @Inject(USER_REPOSITORY) private readonly usersService: IUserRepository,
    @Inject(TAG_REPOSITORY) private readonly tagService: ITagRepository,
    @Inject(UNIT_REPOSITORY) private readonly unitService: IUnitRepository,
  ) {}

  /**
   * Tag là dữ liệu cá nhân: chỉ được dùng tag do chính mình tạo.
   * Kiểm tra cả include lẫn exclude, vì exclude cũng làm lộ thành viên
   * của tag (danh sách kết quả thu hẹp lại).
   */
  async assertTagsOwnedBy(
    criteria: UserFilterCriteria,
    ownerId: number,
  ): Promise<void> {
    const tagIds = [
      ...new Set([
        ...(criteria.tagFilter?.include ?? []),
        ...(criteria.tagFilter?.exclude ?? []),
      ]),
    ];

    if (tagIds.length === 0) {
      return;
    }

    const ownedTags = await this.tagService.findByOwner(ownerId);
    const ownedIds = new Set(ownedTags.map((tag) => tag.id));

    if (!tagIds.every((id) => ownedIds.has(id))) {
      // Cố ý dùng một thông báo chung cho cả "không tồn tại" và "của người
      // khác", không nêu id nào sai, để không lộ id nào có thật.
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_TAG,
        message: 'Tag không hợp lệ',
      });
    }
  }

  async preview(criteria: UserFilterCriteria) {
    const actor = authorize('roster.preview');
    rejectGrants(criteria);
    await this.assertTagsOwnedBy(criteria, actor.userId);
    const ids = await this.resolve(criteria);
    const scope = await unitScope('roster.preview');
    if (!scope) return ids;
    return (await this.usersService.findByIds(ids))
      .filter((u) => scope.includes(u.unitId))
      .map((u) => u.id);
  }
  async resolveUserIds(
    criteria: UserFilterCriteria & { rosterUnitIds?: number[] },
  ): Promise<number[]> {
    if (!sessionProjection('detail', 'mine', 'notice', 'roster'))
      return this.preview(criteria);
    return this.resolve(criteria);
  }
  private async resolve(
    criteria: UserFilterCriteria & { rosterUnitIds?: number[] },
  ) {
    const result = new Set<number>();

    const forest = criteria.unitFilter
      ? new UnitForest(await this.unitService.findAll())
      : null;
    if (forest && criteria.unitFilter?.include.length) {
      const unitIds = forest.subtreeIds(criteria.unitFilter.include);
      const users = await this.usersService.findByUnitIds(unitIds);

      users.forEach((user) => result.add(user.id));
    }

    // Include: Tag
    if (criteria.tagFilter?.include.length) {
      const userIds = await this.resolveTags(criteria.tagFilter.include);

      userIds.forEach((id) => result.add(id));
    }

    // Include: Code
    if (criteria.codeFilter?.include?.length) {
      const userIds = await this.resolveCodes(criteria.codeFilter.include);

      userIds.forEach((id) => result.add(id));
    }

    // Exclude: Unit
    if (forest && criteria.unitFilter?.exclude.length) {
      const unitIds = forest.subtreeIds(criteria.unitFilter.exclude);

      const users = await this.usersService.findByUnitIds(unitIds);

      users.forEach((user) => result.delete(user.id));
    }

    // Exclude: Tag
    if (criteria.tagFilter?.exclude.length) {
      const userIds = await this.resolveTags(criteria.tagFilter.exclude);

      userIds.forEach((id) => result.delete(id));
    }

    // Exclude: Code
    if (criteria.codeFilter?.exclude?.length) {
      const userIds = await this.resolveCodes(criteria.codeFilter.exclude);

      userIds.forEach((id) => result.delete(id));
    }

    if (criteria.rosterUnitIds) {
      const units = new Set(criteria.rosterUnitIds);
      return (await this.usersService.findByIds([...result]))
        .filter((u) => units.has(u.unitId))
        .map((u) => u.id);
    }
    return Array.from(result);
  }

  private async resolveTags(tagIds: number[]): Promise<number[]> {
    const userIdsPerTag = await Promise.all(
      tagIds.map((tagId) => this.tagService.findUserIdsByTag(tagId)),
    );

    return userIdsPerTag.flat();
  }

  private async resolveCodes(codes: string[]): Promise<number[]> {
    const users = await Promise.all(
      codes.map((code) => this.usersService.findByCode(code)),
    );

    return users
      .filter((user): user is NonNullable<typeof user> => user != null)
      .map((user) => user.id);
  }
}
