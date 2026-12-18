import { authorize, hidden, current, unitScope } from '../permissions/policy';
import { Inject, Injectable } from '@nestjs/common';

import { ITagRepository } from './tag.repository';
import { TAG_REPOSITORY } from './tag.repository.token';
import { Tag } from './tag.model';

@Injectable()
export class TagService {
  constructor(
    @Inject(TAG_REPOSITORY)
    private readonly tagRepository: ITagRepository,
  ) {}

  create(name: string, ownerId: number): Promise<Tag> {
    authorize('tag.create', ownerId);
    return this.tagRepository.create({ name, ownerId });
  }

  async delete(id: number, requesterId: number): Promise<void> {
    authorize('tag.delete', requesterId);
    const tag = await this.ensureOwnership(id, requesterId);

    await this.tagRepository.delete(tag.id);
  }

  getOwned(id: number, requesterId: number): Promise<Tag> {
    authorize('tag.read', requesterId);
    return this.ensureOwnership(id, requesterId);
  }

  findByOwner(ownerId: number): Promise<Tag[]> {
    authorize('tag.read', ownerId);
    return this.tagRepository.findByOwner(ownerId);
  }

  async assignToUser(
    tagId: number,
    userId: number,
    requesterId: number,
  ): Promise<void> {
    authorize('tag.assign', requesterId);
    const units = await unitScope('roster.preview');
    await current().repository.checkUser(userId, units);
    await this.ensureOwnership(tagId, requesterId);

    await this.tagRepository.assignToUser(tagId, userId, units);
  }

  async unassignFromUser(
    tagId: number,
    userId: number,
    requesterId: number,
  ): Promise<void> {
    authorize('tag.unassign', requesterId);
    await current().repository.checkUser(
      userId,
      await unitScope('roster.preview'),
    );
    await this.ensureOwnership(tagId, requesterId);

    await this.tagRepository.unassignFromUser(tagId, userId);
  }

  async getUserIdsByTag(tagId: number, requesterId: number): Promise<number[]> {
    authorize('tag.members', requesterId);
    await this.ensureOwnership(tagId, requesterId);
    return this.tagRepository.findUserIdsByTag(
      tagId,
      await unitScope('roster.preview'),
    );
  }

  async findTagsByUserOwnedBy(
    userId: number,
    requesterId: number,
  ): Promise<Tag[]> {
    authorize('tag.read', requesterId);
    await current().repository.checkUser(
      userId,
      await unitScope('roster.preview'),
    );
    const tags = await this.tagRepository.findTagsByUser(userId);
    return tags.filter((tag) => tag.ownerId === requesterId);
  }

  private async ensureOwnership(
    tagId: number,
    requesterId: number,
  ): Promise<Tag> {
    const tag = await this.tagRepository.findById(tagId);

    if (!tag || tag.ownerId !== requesterId) hidden();
    return tag;
  }
}
