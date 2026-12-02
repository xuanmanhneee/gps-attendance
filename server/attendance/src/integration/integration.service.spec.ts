import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException } from '@nestjs/common';

import { AttendanceRecordsService } from '../attendance-record/attendance-records.service';
import { AttendanceSessionsService } from '../attendance-sessions/attendance-sessions.service';
import {
  IIntegrationRepository,
  IntegrationUnitRecord,
} from './integration.repository';
import { INTEGRATION_REPOSITORY } from './integration.token';
import { IntegrationService } from './integration.service';
import { SyncUnitsDto, SyncUsersDto } from './dto/integration.dto';

describe('IntegrationService', () => {
  let moduleRef: TestingModule;
  let service: IntegrationService;
  let repository: jest.Mocked<IIntegrationRepository>;
  let attendanceSessionsService: {
    createIntegrationSession: jest.Mock;
  };

  beforeEach(async () => {
    repository = {
      findActiveClientByApiKeyHash: jest.fn().mockResolvedValue(null),
      findUnitByExternalCode: jest.fn().mockResolvedValue(null),
      upsertUnit: jest.fn(),
      findUserByCode: jest.fn().mockResolvedValue(null),
      findUsersByCodes: jest.fn().mockResolvedValue([]),
      findUsersByIds: jest.fn().mockResolvedValue([]),
      upsertUser: jest.fn().mockResolvedValue(undefined),
      findSessionByExternalId: jest.fn().mockResolvedValue(null),
      findDueWebhookDeliveries: jest.fn().mockResolvedValue([]),
      updateWebhookAttempt: jest.fn().mockResolvedValue(undefined),
    };
    attendanceSessionsService = {
      createIntegrationSession: jest.fn(),
    };
    moduleRef = await Test.createTestingModule({
      providers: [
        IntegrationService,
        { provide: INTEGRATION_REPOSITORY, useValue: repository },
        {
          provide: AttendanceSessionsService,
          useValue: attendanceSessionsService,
        },
        { provide: AttendanceRecordsService, useValue: {} },
      ],
    }).compile();
    service = moduleRef.get(IntegrationService);
  });

  afterEach(async () => {
    await moduleRef.close();
  });

  it('upserts parent units before children even when the child is sent first', async () => {
    const savedUnits = new Map<string, IntegrationUnitRecord>();
    repository.findUnitByExternalCode.mockImplementation(async (code) => {
      return savedUnits.get(code) ?? null;
    });
    repository.upsertUnit.mockImplementation(async (input) => {
      const saved = {
        id: savedUnits.size + 1,
        externalCode: input.externalCode,
        name: input.name,
        parentId: input.parentId,
        level: input.level,
      };
      savedUnits.set(input.externalCode, saved);
      return saved;
    });
    const input: SyncUnitsDto = {
      units: [
        {
          externalCode: 'FACULTY',
          name: 'Faculty',
          parentCode: 'UNIVERSITY',
          level: 2,
        },
        {
          externalCode: 'UNIVERSITY',
          name: 'University',
          level: 1,
        },
      ],
    };

    const result = await service.syncUnits(input);

    expect(repository.upsertUnit.mock.calls.map(([unit]) => unit.externalCode))
      .toEqual(['UNIVERSITY', 'FACULTY']);
    expect(result).toEqual({
      created: 2,
      updated: 0,
      unchanged: 0,
      failed: [],
    });
  });

  it('reports all members of a parent cycle without upserting them', async () => {
    const input: SyncUnitsDto = {
      units: [
        {
          externalCode: 'A',
          name: 'Unit A',
          parentCode: 'B',
          level: 2,
        },
        {
          externalCode: 'B',
          name: 'Unit B',
          parentCode: 'A',
          level: 2,
        },
      ],
    };

    const result = await service.syncUnits(input);

    expect(repository.upsertUnit).not.toHaveBeenCalled();
    expect(result.failed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'A', code: 'INTEGRATION_UNIT_CYCLE' }),
        expect.objectContaining({ key: 'B', code: 'INTEGRATION_UNIT_CYCLE' }),
      ]),
    );
    expect(result.failed).toHaveLength(2);
  });

  it('continues syncing users when an individual unit code is unknown', async () => {
    repository.findUnitByExternalCode.mockImplementation(async (code) =>
      code === 'KNOWN'
        ? {
            id: 4,
            externalCode: 'KNOWN',
            name: 'Known unit',
            parentId: null,
            level: 0,
          }
        : null,
    );
    const input: SyncUsersDto = {
      users: [
        {
          code: 'STUDENT-1',
          fullname: 'Student One',
          role: 'participant',
          unitCode: 'MISSING',
        },
        {
          code: 'STUDENT-2',
          fullname: 'Student Two',
          role: 'participant',
          unitCode: 'KNOWN',
        },
      ],
    };

    const result = await service.syncUsers(input);

    expect(repository.upsertUser).toHaveBeenCalledTimes(1);
    expect(repository.upsertUser).toHaveBeenCalledWith({
      code: 'STUDENT-2',
      fullname: 'Student Two',
      role: 'participant',
      unitId: 4,
    });
    expect(result.created).toBe(1);
    expect(result.failed).toEqual([
      expect.objectContaining({
        key: 'STUDENT-1',
        code: 'INTEGRATION_UNIT_NOT_FOUND',
      }),
    ]);
  });

  it('records a database constraint failure per user and continues the batch', async () => {
    repository.findUnitByExternalCode.mockResolvedValue({
      id: 4,
      externalCode: 'KNOWN',
      name: 'Known unit',
      parentId: null,
      level: 0,
    });
    repository.upsertUser
      .mockRejectedValueOnce({ code: 'P2003' })
      .mockResolvedValueOnce(undefined);
    const input: SyncUsersDto = {
      users: [
        {
          code: 'STUDENT-1',
          fullname: 'Student One',
          role: 'participant',
          unitCode: 'KNOWN',
        },
        {
          code: 'STUDENT-2',
          fullname: 'Student Two',
          role: 'participant',
          unitCode: 'KNOWN',
        },
      ],
    };

    const result = await service.syncUsers(input);

    expect(repository.upsertUser).toHaveBeenCalledTimes(2);
    expect(result.created).toBe(1);
    expect(result.failed).toEqual([
      expect.objectContaining({
        key: 'STUDENT-1',
        code: 'INTEGRATION_USER_SYNC_FAILED',
      }),
    ]);
  });

  it('returns an existing session for normalized idempotent content', async () => {
    const openAt = new Date(Date.now() + 60_000);
    const closeAt = new Date(openAt.getTime() + 60 * 60_000);
    repository.findUsersByCodes.mockResolvedValue([
      {
        id: 1,
        code: 'LECTURER',
        fullname: 'Organizer',
        role: 'organizer',
        unitId: 4,
      },
      {
        id: 2,
        code: 'STUDENT-1',
        fullname: 'Student One',
        role: 'participant',
        unitId: 4,
      },
    ]);
    repository.findSessionByExternalId.mockResolvedValue({
      id: 99,
      integrationClientId: 17,
      externalId: 'CLASS-1',
      title: 'Systems',
      latitude: 10.1234568,
      longitude: 106,
      radius: 30,
      openAt,
      closeAt,
      status: 'open',
      createdBy: 1,
      finalizedAt: null,
      participantIds: [2],
    });

    const outcome = await service.createSession(
      { id: 17 },
      {
        externalId: ' CLASS-1 ',
        lecturerCode: ' LECTURER ',
        title: ' Systems ',
        latitude: 10.12345678,
        longitude: 106,
        radius: 30.001,
        openAt: openAt.toISOString(),
        closeAt: closeAt.toISOString(),
        studentCodes: ['STUDENT-1'],
      },
    );

    expect(outcome.created).toBe(false);
    expect(outcome.session).toMatchObject({
      externalId: 'CLASS-1',
      title: 'Systems',
      participantCount: 1,
    });
    expect(attendanceSessionsService.createIntegrationSession)
      .not.toHaveBeenCalled();
  });

  it('rejects a reused externalId when normalized session content differs', async () => {
    const openAt = new Date(Date.now() + 60_000);
    const closeAt = new Date(openAt.getTime() + 60 * 60_000);
    repository.findUsersByCodes.mockResolvedValue([
      {
        id: 1,
        code: 'LECTURER',
        fullname: 'Organizer',
        role: 'organizer',
        unitId: 4,
      },
      {
        id: 2,
        code: 'STUDENT-1',
        fullname: 'Student One',
        role: 'participant',
        unitId: 4,
      },
    ]);
    repository.findSessionByExternalId.mockResolvedValue({
      id: 99,
      integrationClientId: 17,
      externalId: 'CLASS-1',
      title: 'Different title',
      latitude: 10,
      longitude: 106,
      radius: 30,
      openAt,
      closeAt,
      status: 'open',
      createdBy: 1,
      finalizedAt: null,
      participantIds: [2],
    });

    await expect(
      service.createSession(
        { id: 17 },
        {
          externalId: 'CLASS-1',
          lecturerCode: 'LECTURER',
          title: 'Systems',
          latitude: 10,
          longitude: 106,
          radius: 30,
          openAt: openAt.toISOString(),
          closeAt: closeAt.toISOString(),
          studentCodes: ['STUDENT-1'],
        },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
