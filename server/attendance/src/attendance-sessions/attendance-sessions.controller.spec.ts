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
      {} as never,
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
      {} as never,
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
      {} as never,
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

  it('creates a timetable slot and returns the standard response envelope', async () => {
    const timetableSlot = { id: 21, dayOfWeek: 3, startMinute: 480 };
    const queryService = {
      createTimetableSlot: jest.fn().mockResolvedValue(timetableSlot),
    };
    const controller = new AttendanceSessionsController(
      {} as never,
      queryService as never,
      {} as never,
    );
    const input = {
      dayOfWeek: 3,
      startMinute: 480,
      endMinute: 540,
      roomId: 12,
    };

    await expect(controller.createTimetableSlot(4, input)).resolves.toEqual({
      success: true,
      data: timetableSlot,
    });
    expect(queryService.createTimetableSlot).toHaveBeenCalledWith(4, input);
  });

  it('updates the lecturer assignments for a course section', async () => {
    const assignment = {
      id: 4,
      lecturerIds: [9, 12],
      lecturers: [],
    };
    const queryService = {
      setCourseSectionLecturers: jest.fn().mockResolvedValue(assignment),
    };
    const controller = new AttendanceSessionsController(
      {} as never,
      queryService as never,
      {} as never,
    );

    await expect(
      controller.setCourseSectionLecturers(4, { lecturerIds: [9, 12] }),
    ).resolves.toEqual({ success: true, data: assignment });
    expect(queryService.setCourseSectionLecturers).toHaveBeenCalledWith(4, [
      9, 12,
    ]);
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
        {} as never,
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

describe('AttendanceSessionsController section absence feedback', () => {
  it('lists eligible absence feedback recipients for a section', async () => {
    const overview = {
      students: [{ id: 21, absentCount: 3 }],
    };
    const queryService = {
      getSectionOverview: jest.fn().mockResolvedValue(overview),
    };
    const absenceAlertService = {
      listSectionWarningCandidates: jest
        .fn()
        .mockResolvedValue([{ userId: 21, hasVerifiedEmail: true }]),
    };
    const controller = new AttendanceSessionsController(
      {} as never,
      queryService as never,
      absenceAlertService as never,
    );

    await expect(
      controller.listSectionAbsenceFeedbackRecipients(14),
    ).resolves.toEqual({
      success: true,
      data: [{ userId: 21, hasVerifiedEmail: true }],
    });
    expect(queryService.getSectionOverview).toHaveBeenCalledWith(14);
    expect(
      absenceAlertService.listSectionWarningCandidates,
    ).toHaveBeenCalledWith([{ id: 21, absentCount: 3 }]);
  });

  it('sends feedback only to selected students from the section overview', async () => {
    const overview = {
      section: {
        id: 14,
        code: 'CT1101-A1',
        course: { name: 'Nhập môn CNTT' },
      },
      students: [{ id: 21, absentCount: 3 }],
    };
    const queryService = {
      getSectionOverview: jest.fn().mockResolvedValue(overview),
    };
    const absenceAlertService = {
      sendSectionWarnings: jest
        .fn()
        .mockResolvedValue({ sentStudentEmailCount: 1 }),
    };
    const controller = new AttendanceSessionsController(
      {} as never,
      queryService as never,
      absenceAlertService as never,
    );

    await expect(
      controller.sendSectionAbsenceFeedback(14, { userIds: [21] }),
    ).resolves.toEqual({
      success: true,
      data: { sentStudentEmailCount: 1 },
    });
    expect(queryService.getSectionOverview).toHaveBeenCalledWith(14);
    expect(absenceAlertService.sendSectionWarnings).toHaveBeenCalledWith(
      { id: 14, code: 'CT1101-A1', courseName: 'Nhập môn CNTT' },
      [{ id: 21, absentCount: 3 }],
      [21],
    );
  });
});
