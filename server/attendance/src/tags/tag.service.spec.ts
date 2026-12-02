import { ForbiddenException } from '@nestjs/common';
import { TagService } from './tag.service';
import type { ITagRepository } from './tag.repository';

describe('TagService ownership checks', () => {
  const tag = { id: 1, name: 'Group A', ownerId: 7, createdAt: new Date() };
  let repository: jest.Mocked<ITagRepository>;
  let service: TagService;

  beforeEach(() => {
    repository = {
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      findById: jest.fn().mockResolvedValue(tag),
      findByOwner: jest.fn(),
      assignToUser: jest.fn(),
      unassignFromUser: jest.fn(),
      findUserIdsByTag: jest.fn(),
      findTagsByUser: jest.fn(),
    };
    service = new TagService(repository);
  });

  it('returns a tag to its owner', async () => {
    await expect(service.findByIdForOwner(1, 7)).resolves.toEqual(tag);
  });

  it("rejects reading another user's tag", async () => {
    await expect(service.findByIdForOwner(1, 8)).rejects.toThrow(
      ForbiddenException,
    );
  });
});
