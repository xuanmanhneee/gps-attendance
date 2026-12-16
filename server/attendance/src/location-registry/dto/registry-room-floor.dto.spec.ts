import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateRegistryRoomDto } from './create-registry-room.dto';
import { UpdateRegistryRoomDto } from './update-registry-room.dto';

describe('registry room floor validation', () => {
  it('accepts an omitted floor when creating a room', async () => {
    const dto = plainToInstance(CreateRegistryRoomDto, {
      code: 'A1.1',
      name: 'A1.1',
      buildingId: 1,
    });

    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('accepts an integer floor and rejects non-numeric text when creating a room', async () => {
    const validDto = plainToInstance(CreateRegistryRoomDto, {
      code: 'A1.1',
      name: 'A1.1',
      buildingId: 1,
      floor: '2',
    });
    const invalidDto = plainToInstance(CreateRegistryRoomDto, {
      code: 'A1.2',
      name: 'A1.2',
      buildingId: 1,
      floor: 'tầng 2',
    });

    await expect(validate(validDto)).resolves.toHaveLength(0);
    await expect(validate(invalidDto)).resolves.not.toHaveLength(0);
  });

  it('allows clearing a floor and rejects non-numeric edits', async () => {
    const clearDto = plainToInstance(UpdateRegistryRoomDto, { floor: null });
    const invalidDto = plainToInstance(UpdateRegistryRoomDto, {
      floor: 'ground',
    });

    await expect(validate(clearDto)).resolves.toHaveLength(0);
    await expect(validate(invalidDto)).resolves.not.toHaveLength(0);
  });
});
