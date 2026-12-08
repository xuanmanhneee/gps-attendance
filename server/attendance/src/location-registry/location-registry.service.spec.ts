import { BadRequestException, NotFoundException } from '@nestjs/common';
import { LocationRegistryService } from './location-registry.service';

describe('LocationRegistryService building registration', () => {
  const building = {
    id: 4,
    campusId: 2,
    code: 'A33',
    name: 'Tòa nhà A33',
    latitude: 11.95,
    longitude: 108.44,
    campus: { code: 'DLU', name: 'Đại học Đà Lạt' },
    type: 'BUILDING',
    verified: false,
    status: 'ACTIVE',
  };
  const transaction = {
    building: { create: jest.fn() },
    room: { create: jest.fn(), update: jest.fn() },
    auditLog: { create: jest.fn() },
  };
  const prisma = {
    campus: { findUnique: jest.fn() },
    building: { findUnique: jest.fn() },
    room: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  };
  const service = new LocationRegistryService(prisma as never);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.campus.findUnique.mockResolvedValue({ id: 2 });
    prisma.building.findUnique.mockResolvedValue({
      type: 'BUILDING',
      status: 'INACTIVE',
    });
    transaction.building.create.mockResolvedValue(building);
    transaction.room.create.mockResolvedValue({
      id: 50,
      code: 'DEMO-BUILDING-001.1',
      name: 'DEMO-BUILDING-001.1',
      buildingId: 26,
      floor: null,
      status: 'INACTIVE',
    });
    transaction.auditLog.create.mockResolvedValue({});
    prisma.$transaction.mockImplementation((callback: (tx: typeof transaction) => unknown) =>
      callback(transaction),
    );
  });

  it('creates an unverified building without field-test settings and audits its coordinates', async () => {
    const result = await service.createBuilding(
      {
        campusId: 2,
        code: ' A33 ',
        name: ' Tòa nhà A33 ',
        latitude: 11.95,
        longitude: 108.44,
      },
      9,
    );

    expect(transaction.building.create).toHaveBeenCalledWith({
      data: {
        campusId: 2,
        code: 'A33',
        name: 'Tòa nhà A33',
        latitude: 11.95,
        longitude: 108.44,
        type: 'BUILDING',
        verified: false,
      },
      include: { campus: { select: { code: true, name: true } } },
    });
    expect(transaction.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorUserId: 9,
        action: 'LOCATION_REGISTRY_CREATED',
        entityType: 'Building',
        entityId: '4',
        metadata: expect.objectContaining({
          before: null,
          after: expect.objectContaining({
            latitude: 11.95,
            longitude: 108.44,
            geofenceRadius: null,
            gpsAccuracyThreshold: null,
            verified: false,
          }),
        }),
      }),
    });
    expect(result).toEqual(
      expect.objectContaining({
        id: 4,
        code: 'A33',
        geofenceRadius: null,
        gpsAccuracyThreshold: null,
        verified: false,
      }),
    );
  });

  it('rejects registration for a campus that does not exist', async () => {
    prisma.campus.findUnique.mockResolvedValue(null);

    await expect(
      service.createBuilding(
        {
          campusId: 99,
          code: 'A33',
          name: 'Tòa nhà A33',
          latitude: 11.95,
          longitude: 108.44,
        },
        9,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('creates an inactive room for an inactive building', async () => {
    const result = await service.createRoom(
      {
        code: 'DEMO-BUILDING-001.1',
        name: 'DEMO-BUILDING-001.1',
        buildingId: 26,
      },
      9,
    );

    expect(transaction.room.create).toHaveBeenCalledWith({
      data: {
        code: 'DEMO-BUILDING-001.1',
        name: 'DEMO-BUILDING-001.1',
        buildingId: 26,
        floor: null,
        status: 'INACTIVE',
        building: null,
      },
    });
    expect(result.status).toBe('INACTIVE');
  });

  it('rejects linking a room to a facility', async () => {
    prisma.building.findUnique.mockResolvedValue({
      type: 'FACILITY',
      status: 'ACTIVE',
    });

    await expect(
      service.createRoom(
        { code: 'FACILITY.1', name: 'FACILITY.1', buildingId: 19 },
        9,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('moves a room into an inactive building as inactive', async () => {
    prisma.room.findUnique.mockResolvedValue({
      id: 50,
      code: 'A1.1',
      name: 'A1.1',
      buildingId: 1,
      floor: null,
      status: 'ACTIVE',
      registryBuilding: { status: 'ACTIVE' },
    });
    transaction.room.update.mockResolvedValue({
      id: 50,
      code: 'A1.1',
      name: 'A1.1',
      buildingId: 26,
      floor: null,
      status: 'INACTIVE',
    });

    await service.updateRoom(50, { buildingId: 26 }, 9);

    expect(transaction.room.update).toHaveBeenCalledWith({
      where: { id: 50 },
      data: { buildingId: 26, status: 'INACTIVE' },
    });
  });

  it('does not activate a room in an inactive building', async () => {
    prisma.room.findUnique.mockResolvedValue({
      id: 50,
      code: 'DEMO-BUILDING-001.1',
      name: 'DEMO-BUILDING-001.1',
      buildingId: 26,
      floor: null,
      status: 'INACTIVE',
      registryBuilding: { status: 'INACTIVE' },
    });

    await expect(
      service.updateRoom(50, { status: 'ACTIVE' }, 9),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
