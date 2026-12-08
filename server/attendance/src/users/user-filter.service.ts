import { Injectable } from '@nestjs/common';
import type { UserFilterCriteria } from '@gps-attendance/shared';
import { UsersService } from './users.service';
import { TagService } from '../tags/tag.service';
import { UnitService } from '../units/units.service';

@Injectable()
export class UserFilterService {
  constructor(
    private readonly usersService: UsersService,
    private readonly tagService: TagService,
    private readonly unitService: UnitService,
  ) {}


  async resolveUserIds(
    criteria?: UserFilterCriteria,
    baseUserIds: number[] = [],
  ): Promise<number[]> {
    if (!criteria && baseUserIds.length === 0) {
      return this.participantIds(await this.usersService.findAll());
    }
    if (!criteria) {
      const participantIds = new Set(
        this.participantIds(await this.usersService.findByIds(baseUserIds)),
      );
      return baseUserIds.filter((id) => participantIds.has(id));
    }

    const cohortInclude = criteria.cohortFilter?.include ?? [];
    const initialUserIds =
      cohortInclude.length > 0
        ? this.participantIds(
            await this.usersService.findByCohorts(cohortInclude),
          )
        : baseUserIds;
    const result = new Set(initialUserIds);

    const legacyCodes: string[] = criteria?.codeFilter?.addCodes ?? [];
    if (legacyCodes.some((code) => code.toUpperCase() === 'ALL')) {
      const allParticipants = this.participantIds(
        await this.usersService.findAll(),
      );
      allParticipants.forEach((id) => result.add(id));
    } else if (legacyCodes.length > 0) {
      const userIds = await this.resolveCodes(legacyCodes);
      userIds.forEach((id) => result.add(id));
    }

    // Include: Unit
    if (criteria.unitFilter && criteria.unitFilter.include?.length) {
      const unitIds = await this.resolveUnitSubtreeIds(
        criteria.unitFilter.include,
      );
      const users = await this.usersService.findByUnitIds(unitIds);
      users.forEach((user) => result.add(user.id));
    }

    // Include: Tag
    if (criteria.tagFilter?.include?.length) {
      const userIds = await this.resolveTags(criteria.tagFilter.include);
      userIds.forEach((id) => result.add(id));
    }

    // Include: Code
    if (criteria.codeFilter?.include?.length) {
      const userIds = await this.resolveCodes(criteria.codeFilter.include);
      userIds.forEach((id) => result.add(id));
    }

    // Exclude: Unit
    if (criteria.unitFilter?.exclude?.length) {
      const unitIds = await this.resolveUnitSubtreeIds(
        criteria.unitFilter.exclude,
      );
      const users = await this.usersService.findByUnitIds(unitIds);
      users.forEach((user) => result.delete(user.id));
    }

    // Exclude: Tag
    if (criteria.tagFilter?.exclude?.length) {
      const userIds = await this.resolveTags(criteria.tagFilter.exclude);
      userIds.forEach((id) => result.delete(id));
    }

    // Exclude: Code
    if (criteria.codeFilter?.exclude?.length) {
      const userIds = await this.resolveCodes(criteria.codeFilter.exclude);
      userIds.forEach((id) => result.delete(id));
    }

    if (criteria.cohortFilter?.exclude?.length) {
      const users = await this.usersService.findByCohorts(
        criteria.cohortFilter.exclude,
      );
      users.forEach((user) => result.delete(user.id));
    }

    const participantIds = new Set(
      this.participantIds(await this.usersService.findByIds([...result])),
    );
    return [...result].filter((id) => participantIds.has(id));
  }

  private participantIds(
    users: Awaited<ReturnType<UsersService['findAll']>>,
  ): number[] {
    return users
      .filter((user) => user.role === 'participant')
      .map((user) => user.id);
  }

  private async resolveTags(tagIds: number[]): Promise<number[]> {
    const userIdsPerTag = await Promise.all(
      tagIds.map((tagId) => this.tagService.findUserIdsByTag(tagId)),
    );
    return userIdsPerTag.flat();
  }

  private async resolveCodes(codes: string[]): Promise<number[]> {
    const users = await Promise.all(
      codes.map((code) => this.usersService.findByCode(code.trim())),
    );
    return users
      .filter((user): user is NonNullable<typeof user> => user != null)
      .map((user) => user.id);
  }

  private async resolveUnitSubtreeIds(unitIds: number[]): Promise<number[]> {
    if (!unitIds || !unitIds.length) {
      return [];
    }
    const forest = await this.unitService.getForest();
    const subtreeIds = new Set<number>();

    for (const unitId of unitIds) {
      const node = forest.find(unitId);
      if (!node) {
        continue;
      }

      const pending = [node];
      while (pending.length > 0) {
        const current = pending.pop()!;
        subtreeIds.add(current.id);
        pending.push(...current.children);
      }
    }

    return Array.from(subtreeIds);
  }
}
