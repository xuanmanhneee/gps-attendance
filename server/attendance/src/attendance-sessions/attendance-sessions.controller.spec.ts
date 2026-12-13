import { AttendanceSessionsController } from './attendance-sessions.controller';

describe('AttendanceSessionsController live attendance conditional responses', () => {
  const user = {
    userId: 7,
    username: 'lecturer',
    role: 'organizer' as const,
  };

  it('sends a bodyless 304 when the live snapshot is unchanged', async () => {
    const queryService = {
      getLiveSnapshot: jest
        .fn()
        .mockResolvedValue({ etag: '"v12"', notModified: true }),
    };
    const response = {
      header: jest.fn().mockReturnThis(),
      code: jest.fn().mockReturnThis(),
      send: jest.fn(),
    };
    const controller = new AttendanceSessionsController(
      {} as never,
      queryService as never,
    );

    await controller.getLiveSnapshot(5, user, '"v12"', response as never);

    expect(queryService.getLiveSnapshot).toHaveBeenCalledWith(5, user, '"v12"');
    expect(response.header).toHaveBeenCalledWith('ETag', '"v12"');
    expect(response.header).toHaveBeenCalledWith('Cache-Control', 'no-cache');
    expect(response.code).toHaveBeenCalledWith(304);
    expect(response.send).toHaveBeenCalledWith();
  });

  it('returns the standard response envelope with an ETag when the snapshot changed', async () => {
    const snapshot = { sessionStatus: 'open', records: [] };
    const queryService = {
      getLiveSnapshot: jest
        .fn()
        .mockResolvedValue({ etag: '"v13"', notModified: false, snapshot }),
    };
    const response = {
      header: jest.fn().mockReturnThis(),
      code: jest.fn().mockReturnThis(),
      send: jest.fn(),
    };
    const controller = new AttendanceSessionsController(
      {} as never,
      queryService as never,
    );

    await controller.getLiveSnapshot(5, user, '"v12"', response as never);

    expect(response.code).toHaveBeenCalledWith(200);
    expect(response.send).toHaveBeenCalledWith({
      success: true,
      data: snapshot,
    });
  });

  it('returns absence statistics for the requested period', async () => {
    const statistics = {
      totalAbsences: 4,
      affectedStudentCount: 2,
      affectedSessionCount: 2,
      byPeriod: [],
      byEvent: [],
      faculties: [],
    };
    const queryService = {
      getAbsenceStatistics: jest.fn().mockResolvedValue(statistics),
    };
    const controller = new AttendanceSessionsController(
      {} as never,
      queryService as never,
    );

    await expect(
      controller.getAbsenceStatistics({
        from: '2026-10-01T00:00:00.000Z',
        to: '2026-10-31T23:59:59.999Z',
      }),
    ).resolves.toEqual({ success: true, data: statistics });
    expect(queryService.getAbsenceStatistics).toHaveBeenCalledWith(
      '2026-10-01T00:00:00.000Z',
      '2026-10-31T23:59:59.999Z',
    );
  });

  describe('AttendanceSessionsController course import', () => {
    it('passes the authenticated User id and normalized import groups to the service', async () => {
      const queryService = {
        importCourses: jest.fn().mockResolvedValue({
          createdCodes: ['CT1101'],
          createdSectionCodes: ['23120CT110103'],
        }),
      };
      const controller = new AttendanceSessionsController(
        {} as never,
        queryService as never,
      );
      const dto = {
        courses: [{ code: 'CT1101', name: 'Nhập môn CNTT', credits: 0 }],
        sections: [
          { code: '23120CT110103', courseCode: 'CT1101', termCode: '231' },
        ],
        terms: [
          { termCode: '231', startDate: '2023-08-15', endDate: '2024-01-31' },
        ],
      };
      const admin = { ...user, role: 'admin' as const };

      await controller.importCourses(dto, admin);

      expect(queryService.importCourses).toHaveBeenCalledWith(
        dto.courses,
        dto.sections,
        dto.terms,
        admin.userId,
      );
    });
  });
});
