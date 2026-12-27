import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import {
  AttendanceSessionQueryService,
  createRegisteredDeviceLookupBatches,
} from './attendance-session-query.service';

describe('AttendanceSessionQueryService', () => {
  it('chunks registered-device lookups below PostgreSQL parameter limits', () => {
    const attempts = Array.from({ length: 25_001 }, (_, index) => ({
      userId: index + 1,
      deviceId: `device-${index + 1}`,
    }));

    const batches = createRegisteredDeviceLookupBatches(attempts);

    expect(batches).toHaveLength(2);
    expect(
      batches.map(({ userIds, deviceIds }) => [
        userIds.length,
        deviceIds.length,
      ]),
    ).toEqual([
      [25_000, 25_000],
      [1, 1],
    ]);
  });

  const makeService = (prisma: Record<string, any>) =>
    new AttendanceSessionQueryService(
      { findByIdForUser: jest.fn().mockResolvedValue({ id: 12 }) } as any,
      {} as any,
      {} as any,
      prisma as any,
    );

  it('exports only completed, non-cancelled sessions with missing records left blank', async () => {
    const courseSection = {
      id: 14,
      code: 'CT1101-A1',
      course: { code: 'CT1101', name: 'Nhập môn CNTT' },
      term: { name: 'Học kỳ 1', academicYear: '2026-2027', semester: 1 },
      enrollments: [
        {
          status: 'active',
          user: { id: 8, code: 'SV008', fullname: 'Sinh viên A' },
        },
      ],
      attendanceSessions: [
        {
          id: 31,
          title: 'Buổi đã đóng sớm',
          openAt: new Date('2026-12-20T01:00:00.000Z'),
          closeAt: new Date('2026-12-20T02:00:00.000Z'),
          status: 'closed',
        },
        {
          id: 32,
          title: 'Buổi đang diễn ra',
          openAt: new Date('2999-12-26T01:00:00.000Z'),
          closeAt: new Date('2999-12-26T02:00:00.000Z'),
          status: 'open',
        },
        {
          id: 33,
          title: 'Buổi không có bản ghi',
          openAt: new Date('2026-12-21T01:00:00.000Z'),
          closeAt: new Date('2026-12-21T02:00:00.000Z'),
          status: 'closed',
        },
      ],
    };
    const attendanceRecord = {
      findMany: jest.fn().mockResolvedValue([
        {
          userId: 8,
          sessionId: 31,
          status: 'present',
          checkedInAt: new Date('2026-12-20T01:10:00.000Z'),
        },
      ]),
    };
    const service = makeService({
      courseSection: { findUnique: jest.fn().mockResolvedValue(courseSection) },
      attendanceRecord,
    });

    await expect(service.getSectionAttendanceMatrix(14)).resolves.toMatchObject({
      sessions: [
        { id: 31, title: 'Buổi đã đóng sớm' },
        { id: 33, title: 'Buổi không có bản ghi' },
      ],
      students: [
        {
          userId: 8,
          records: [
            { sessionId: 31, status: 'present' },
            { sessionId: 33, status: null, checkedInAt: null },
          ],
        },
      ],
    });
    expect(attendanceRecord.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: { in: [8] }, sessionId: { in: [31, 33] } },
      }),
    );
  });

  it('includes course and location details in student session responses', async () => {
    const courseSection = {
      id: 19,
      code: 'CT1101-A1',
      course: { code: 'CT1101', name: 'Nhập môn CNTT' },
    };
    const attendanceSessionsService = {
      findByIds: jest.fn().mockResolvedValue([
        {
          id: 41,
          title: 'Phiên điểm danh',
          latitude: 11.946839,
          longitude: 108.504291,
          radius: 50,
          buildingId: 3,
          roomId: 8,
          building: { id: 3, code: 'A3', name: 'Tòa A3' },
          room: { id: 8, code: 'A3.2', name: 'Phòng A3.2', floor: '2' },
          courseSection,
          openAt: new Date('2026-12-21T02:00:00.000Z'),
          closeAt: new Date('2026-12-21T04:00:00.000Z'),
          status: 'open',
        },
      ]),
    };
    const attendanceRecordsService = {
      findByUser: jest.fn().mockResolvedValue([
        {
          sessionId: 41,
          userId: 7,
          status: 'present',
          checkedInAt: new Date('2026-12-21T02:08:00.000Z'),
        },
      ]),
    };
    const service = new AttendanceSessionQueryService(
      attendanceSessionsService as any,
      attendanceRecordsService as any,
      {} as any,
      {} as any,
    );

    const [session] = await service.getMySessions(7);

    expect(session.courseSection).toEqual(courseSection);
    expect(session.location).toEqual({
      building: { id: 3, code: 'A3', name: 'Tòa A3' },
      room: { id: 8, code: 'A3.2', name: 'Phòng A3.2', floor: '2' },
    });
  });

  it('replaces section lecturers and keeps the primary lecturer in sync', async () => {
    const transaction = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4 }),
        update: jest.fn().mockResolvedValue({ id: 4 }),
      },
      courseSectionLecturer: {
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        createMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([
          { id: 9, code: 'GV009', fullname: 'Giảng viên A' },
          { id: 12, code: 'GV012', fullname: 'Giảng viên B' },
        ]),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(transaction)),
    };
    const service = makeService(prisma);

    await expect(service.setCourseSectionLecturers(4, [9, 12])).resolves.toEqual(
      {
        id: 4,
        lecturerIds: [9, 12],
        lecturers: [
          { id: 9, code: 'GV009', fullname: 'Giảng viên A' },
          { id: 12, code: 'GV012', fullname: 'Giảng viên B' },
        ],
      },
    );
    expect(transaction.courseSectionLecturer.deleteMany).toHaveBeenCalledWith({
      where: { courseSectionId: 4, userId: { notIn: [9, 12] } },
    });
    expect(transaction.courseSectionLecturer.createMany).toHaveBeenCalledWith({
      data: [
        { courseSectionId: 4, userId: 9 },
        { courseSectionId: 4, userId: 12 },
      ],
      skipDuplicates: true,
    });
    expect(transaction.courseSection.update).toHaveBeenCalledWith({
      where: { id: 4 },
      data: { lecturerId: 9 },
    });
  });

  it('allows clearing every section lecturer assignment', async () => {
    const transaction = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4 }),
        update: jest.fn().mockResolvedValue({ id: 4 }),
      },
      courseSectionLecturer: {
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        createMany: jest.fn(),
      },
      user: { findMany: jest.fn() },
    };
    const service = makeService({
      $transaction: jest.fn((callback) => callback(transaction)),
    });

    await expect(service.setCourseSectionLecturers(4, [])).resolves.toEqual({
      id: 4,
      lecturerIds: [],
      lecturers: [],
    });
    expect(transaction.courseSectionLecturer.deleteMany).toHaveBeenCalledWith({
      where: { courseSectionId: 4 },
    });
    expect(transaction.user.findMany).not.toHaveBeenCalled();
    expect(transaction.courseSection.update).toHaveBeenCalledWith({
      where: { id: 4 },
      data: { lecturerId: null },
    });
  });

  it('rejects assignments containing a non-organizer without changing the section', async () => {
    const transaction = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4 }),
        update: jest.fn(),
      },
      courseSectionLecturer: {
        deleteMany: jest.fn(),
        createMany: jest.fn(),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([
          { id: 9, code: 'GV009', fullname: 'Giảng viên A' },
        ]),
      },
    };
    const service = makeService({
      $transaction: jest.fn((callback) => callback(transaction)),
    });

    await expect(
      service.setCourseSectionLecturers(4, [9, 12]),
    ).rejects.toThrow(BadRequestException);
    expect(transaction.courseSectionLecturer.deleteMany).not.toHaveBeenCalled();
    expect(transaction.courseSection.update).not.toHaveBeenCalled();
  });

  it('returns live attendance statuses from the Redis-backed buffer for an authorized open session', async () => {
    const session = { id: 12, status: 'open' };
    const findByIdForUser = jest.fn().mockResolvedValue(session);
    const findCachedByIdForUser = jest.fn().mockResolvedValue(session);
    const findBufferedStatusesBySession = jest.fn().mockResolvedValue([
      {
        userId: 81,
        status: 'present',
        checkedInAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
    ]);
    const getBufferVersion = jest.fn().mockResolvedValue(17);
    const prisma = {};
    const service = new AttendanceSessionQueryService(
      { findByIdForUser, findCachedByIdForUser } as any,
      { findBufferedStatusesBySession, getBufferVersion } as any,
      {} as any,
      prisma as any,
    );

    await expect(
      service.getLiveSnapshot(12, { userId: 7, role: 'organizer' }),
    ).resolves.toEqual({
      etag: '"v17"',
      notModified: false,
      snapshot: {
        sessionStatus: 'open',
        records: [
          {
            userId: 81,
            status: 'present',
            checkedInAt: '2026-12-01T10:00:00.000Z',
            updatedAt: '2026-12-01T10:00:00.000Z',
          },
        ],
      },
    });
    expect(findCachedByIdForUser).toHaveBeenCalledWith(12, {
      userId: 7,
      role: 'organizer',
    });
    expect(findByIdForUser).not.toHaveBeenCalled();
    expect(findBufferedStatusesBySession).toHaveBeenCalledWith(12);
    expect(prisma).toEqual({});
  });

  it('returns 304 metadata without reading the full roster when the ETag matches', async () => {
    const findBufferedStatusesBySession = jest.fn();
    const getBufferVersion = jest.fn().mockResolvedValue(4);
    const service = new AttendanceSessionQueryService(
      {
        findCachedByIdForUser: jest.fn().mockResolvedValue({
          id: 12,
          status: 'open',
        }),
      } as any,
      { findBufferedStatusesBySession, getBufferVersion } as any,
      {} as any,
      {} as any,
    );

    await expect(
      service.getLiveSnapshot(12, { userId: 7, role: 'organizer' }, '"v4"'),
    ).resolves.toEqual({ etag: '"v4"', notModified: true });
    expect(getBufferVersion).toHaveBeenCalledWith(12);
    expect(findBufferedStatusesBySession).not.toHaveBeenCalled();
  });

  it('does not read attendance records from the buffer after the session is closed', async () => {
    const findBufferedStatusesBySession = jest.fn();
    const service = new AttendanceSessionQueryService(
      {
        findCachedByIdForUser: jest.fn().mockResolvedValue({
          id: 12,
          status: 'closed',
        }),
      } as any,
      {
        findBufferedStatusesBySession,
        getBufferVersion: jest.fn().mockResolvedValue(3),
      } as any,
      {} as any,
      {} as any,
    );

    await expect(
      service.getLiveSnapshot(12, { userId: 7, role: 'organizer' }),
    ).resolves.toEqual({
      etag: '"v3"',
      notModified: false,
      snapshot: { sessionStatus: 'closed', records: [] },
    });
    expect(findBufferedStatusesBySession).not.toHaveBeenCalled();
  });

  it('returns the active roster for an assigned lecturer', async () => {
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({
          id: 4,
          code: 'CNTT101-01',
          capacity: 60,
          lecturerId: 9,
          course: { code: 'CNTT101', name: 'Nhập môn CNTT' },
          term: { name: 'Học kỳ 1', academicYear: '2026-2027', semester: 1 },
        }),
      },
      classEnrollment: {
        findMany: jest.fn().mockResolvedValue([
          {
            user: {
              id: 101,
              code: 'SV001',
              fullname: 'Nguyễn An',
              email: null,
            },
            enrolledAt: new Date('2026-09-01T00:00:00.000Z'),
          },
        ]),
      },
    };
    const service = makeService(prisma);

    const result = await service.getSectionRoster(4, {
      userId: 9,
      role: 'organizer',
    });

    expect(result.students).toEqual([
      {
        id: 101,
        code: 'SV001',
        fullname: 'Nguyễn An',
        email: null,
        dateOfBirth: null,
        gender: null,
        cohort: null,
        academicYear: null,
        studyMode: null,
        enrolledAt: '2026-09-01T00:00:00.000Z',
      },
    ]);
    expect(prisma.classEnrollment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { courseSectionId: 4, status: 'active' },
      }),
    );
  });

  it('denies roster access to lecturers not assigned to the section', async () => {
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4, lecturerId: 10 }),
      },
      classEnrollment: { findMany: jest.fn() },
    };
    const service = makeService(prisma);

    await expect(
      service.getSectionRoster(4, { userId: 9, role: 'organizer' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.classEnrollment.findMany).not.toHaveBeenCalled();
  });

  it('expands an existing section capacity to 10000', async () => {
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4, capacity: 40 }),
        update: jest.fn().mockResolvedValue({ id: 4, capacity: 10000 }),
      },
    };
    const service = makeService(prisma);

    await expect(service.expandCourseSectionCapacity(4)).resolves.toEqual({
      id: 4,
      capacity: 10000,
    });
    expect(prisma.courseSection.update).toHaveBeenCalledWith({
      where: { id: 4 },
      data: { capacity: 10000 },
      select: { id: true, capacity: true },
    });
  });

  it('does not update a section that already has capacity 10000', async () => {
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4, capacity: 10000 }),
        update: jest.fn(),
      },
    };
    const service = makeService(prisma);

    await expect(service.expandCourseSectionCapacity(4)).resolves.toEqual({
      id: 4,
      capacity: 10000,
    });
    expect(prisma.courseSection.update).not.toHaveBeenCalled();
  });

  it('reports a missing section when expanding capacity', async () => {
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue(null),
        update: jest.fn(),
      },
    };
    const service = makeService(prisma);

    await expect(
      service.expandCourseSectionCapacity(404),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.courseSection.update).not.toHaveBeenCalled();
  });

  it('summarizes only scoped sessions and ranks absent students', async () => {
    const prisma = {
      attendanceSession: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 12,
            title: 'Session Twelve',
            openAt: new Date('2026-09-01T08:00:00.000Z'),
            closeAt: new Date('2026-09-01T09:00:00.000Z'),
            status: 'closed',
            attendanceRecords: [
              {
                userId: 4,
                status: 'absent',
                user: {
                  code: 'S004',
                  fullname: 'Student Four',
                  cohort: 'CTK47B',
                },
              },
              {
                userId: 4,
                status: 'present',
                user: { code: 'S004', fullname: 'Student Four' },
              },
              {
                userId: 5,
                status: 'late',
                user: { code: 'S005', fullname: 'Student Five' },
              },
            ],
            attempts: [
              {
                id: 90,
                userId: 5,
                reasons: ['LOW_LOCATION_ACCURACY'],
                serverTimestamp: new Date('2026-09-01T08:01:00.000Z'),
                user: { code: 'S005', fullname: 'Student Five' },
              },
            ],
          },
        ]),
      },
    };
    const service = makeService(prisma);

    const analytics = await service.getLecturerAnalytics(2);

    expect(prisma.attendanceSession.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { createdBy: 2 } }),
    );
    expect(analytics).toMatchObject({
      totalSessions: 1,
      totalStudents: 2,
      totalRecords: 3,
      presentCount: 1,
      lateCount: 1,
      absentCount: 1,
      attendanceRate: 67,
      reviewCount: 1,
      reviewItems: [
        {
          attemptId: 90,
          sessionId: 12,
          sessionTitle: 'Session Twelve',
          sessionOpenAt: '2026-09-01T08:00:00.000Z',
          userId: 5,
          userCode: 'S005',
          fullname: 'Student Five',
          reasons: ['LOW_LOCATION_ACCURACY'],
          attemptedAt: '2026-09-01T08:01:00.000Z',
        },
      ],
      atRiskStudents: [
        {
          userId: 4,
          cohort: 'CTK47B',
          absentCount: 1,
          closedAbsentCount: 1,
          totalSessions: 2,
          attendanceRate: 50,
        },
      ],
    });
  });

  it('returns all absent students so the dashboard can monitor everyone above its absence threshold', async () => {
    const students = Array.from({ length: 11 }, (_, index) => ({
      userId: index + 1,
      status: 'absent',
      user: {
        code: `S${String(index + 1).padStart(3, '0')}`,
        fullname: `Student ${index + 1}`,
      },
    }));
    const sessions = Array.from({ length: 6 }, (_, index) => ({
      id: index + 1,
      title: `Session ${index + 1}`,
      openAt: new Date(
        `2026-09-${String(index + 1).padStart(2, '0')}T08:00:00.000Z`,
      ),
      closeAt: new Date(
        `2026-09-${String(index + 1).padStart(2, '0')}T09:00:00.000Z`,
      ),
      status: 'closed',
      attendanceRecords: students,
      attempts: [],
    }));
    const service = makeService({
      attendanceSession: {
        findMany: jest.fn().mockResolvedValue(sessions),
      },
    });

    const analytics = await service.getLecturerAnalytics(2);

    expect(analytics.atRiskStudents).toHaveLength(11);
    expect(
      analytics.atRiskStudents.every((student) => student.absentCount === 6),
    ).toBe(true);
    expect(
      analytics.atRiskStudents.every(
        (student) => student.closedAbsentCount === 6,
      ),
    ).toBe(true);
  });

  it('counts only closed non-cancelled sessions for manual absence alerts', async () => {
    const user = {
      userId: 7,
      status: 'absent',
      user: { code: 'S007', fullname: 'Student Seven' },
    };
    const sessions = [
      { id: 1, status: 'closed', closeAt: new Date(Date.now() - 60_000) },
      { id: 2, status: 'open', closeAt: new Date(Date.now() + 60_000) },
      { id: 3, status: 'cancelled', closeAt: new Date(Date.now() - 60_000) },
    ].map((session) => ({
      ...session,
      title: `Session ${session.id}`,
      openAt: new Date(Date.now() - 120_000),
      attendanceRecords: [user],
      attempts: [],
    }));
    const service = makeService({
      attendanceSession: {
        findMany: jest.fn().mockResolvedValue(sessions),
      },
    });

    const analytics = await service.getLecturerAnalytics(2);

    expect(analytics.atRiskStudents[0]).toMatchObject({
      userId: 7,
      absentCount: 3,
      closedAbsentCount: 1,
    });
  });

  it('imports existing student codes and reports unknown codes', async () => {
    const tx = {
      classEnrollment: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ userId: 10, status: 'active' }]),
        count: jest.fn().mockResolvedValue(1),
        upsert: jest.fn().mockResolvedValue({}),
      },
      user: { update: jest.fn().mockResolvedValue({ id: 11, code: 'S002' }) },
    };
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4, capacity: 5 }),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 10,
            code: 'S001',
            role: 'participant',
            fullname: 'Student One',
            account: { username: 'S001' },
          },
          {
            id: 11,
            code: 'S002',
            role: 'participant',
            fullname: 'Student Two',
            account: { username: 'S002' },
          },
        ]),
      },
      account: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    const result = await service.importSectionRoster(4, [
      'S001',
      ' S002 ',
      'UNKNOWN',
    ]);

    expect(result).toEqual({
      importedCodes: ['S002'],
      alreadyEnrolledCodes: ['S001'],
      unknownCodes: ['UNKNOWN'],
      duplicateCodes: [],
      capacityExceededCodes: [],
      createdAccountCodes: [],
      oneTimeCredentials: [],
      usernameConflictCodes: [],
      missingAccountDataCodes: ['UNKNOWN'],
      conflictingCodes: [],
      totalRows: 3,
      studentsEnrolled: 1,
      lecturersAssigned: 0,
      createdAccounts: 0,
      updatedAccounts: 2,
      errors: [
        {
          row: 4,
          code: 'ATTENDANCE_SESSION_ROSTER_MISSING_NAME',
          reason: 'Không tìm thấy tài khoản UNKNOWN; cần có họ tên để tạo mới.',
        },
      ],
    });
    expect(tx.classEnrollment.upsert).toHaveBeenCalledWith({
      where: { courseSectionId_userId: { courseSectionId: 4, userId: 11 } },
      update: { status: 'active' },
      create: { courseSectionId: 4, userId: 11, status: 'active' },
    });
    expect(prisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          code: {
            in: ['S001', 'S002', 'UNKNOWN'],
            mode: 'insensitive',
          },
        },
      }),
    );
  });

  it('reports duplicate student codes by row while processing the first occurrence', async () => {
    const tx = {
      classEnrollment: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        upsert: jest.fn(),
      },
    };
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4, capacity: 5 }),
      },
      user: { findMany: jest.fn().mockResolvedValue([]) },
      account: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    const result = await service.importSectionRoster(4, [' sv001 ', 'SV001']);
    expect(result.duplicateCodes).toEqual(['SV001']);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        {
          row: 3,
          code: 'ATTENDANCE_SESSION_ROSTER_DUPLICATE_CODE',
          reason: 'Mã SV001 đã xuất hiện ở dòng 2.',
        },
        expect.objectContaining({
          row: 2,
          code: 'ATTENDANCE_SESSION_ROSTER_MISSING_NAME',
        }),
      ]),
    );
    expect(prisma.user.findMany).toHaveBeenCalled();
  });

  it('does not import students beyond section capacity', async () => {
    const tx = {
      classEnrollment: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(1),
        upsert: jest.fn().mockResolvedValue({}),
      },
      user: { update: jest.fn().mockResolvedValue({ id: 11, code: 'S002' }) },
    };
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4, capacity: 1 }),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 11,
            code: 'S002',
            role: 'participant',
            fullname: 'Student Two',
            account: { username: 'S002' },
          },
        ]),
      },
      account: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    const result = await service.importSectionRoster(4, ['S002']);

    expect(result.importedCodes).toEqual([]);
    expect(result.capacityExceededCodes).toEqual(['S002']);
    expect(result.createdAccountCodes).toEqual([]);
    expect(result.usernameConflictCodes).toEqual([]);
    expect(result.missingAccountDataCodes).toEqual([]);
    expect(result.conflictingCodes).toEqual([]);
    expect(tx.classEnrollment.upsert).not.toHaveBeenCalled();
  });

  it('uses the 10000-student default capacity when no capacity is set', async () => {
    const students = Array.from({ length: 301 }, (_, index) => ({
      id: index + 1,
      code: `S${String(index + 1).padStart(3, '0')}`,
      role: 'participant',
      fullname: `Student ${index + 1}`,
      account: { username: `S${String(index + 1).padStart(3, '0')}` },
    }));
    const tx = {
      classEnrollment: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(9999),
        upsert: jest.fn().mockResolvedValue({}),
      },
      user: {
        update: jest.fn((args: { where: { id: number } }) =>
          Promise.resolve({
            id: args.where.id,
            code: `S${String(args.where.id).padStart(3, '0')}`,
          }),
        ),
      },
    };
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4, capacity: null }),
      },
      user: { findMany: jest.fn().mockResolvedValue(students) },
      account: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    const result = await service.importSectionRoster(
      4,
      students.map(({ code }) => code),
    );

    expect(result.importedCodes).toHaveLength(1);
    expect(result.capacityExceededCodes).toHaveLength(300);
    expect(tx.classEnrollment.upsert).toHaveBeenCalledTimes(1);
  });

  it('creates a new account with a one-time random password and requires password change', async () => {
    const tx = {
      classEnrollment: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        upsert: jest.fn().mockResolvedValue({}),
      },
      user: {
        create: jest.fn().mockResolvedValue({ id: 25, code: '231025' }),
      },
      unit: {
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest
          .fn()
          .mockImplementation(
            ({ create }: { create: { externalCode: string } }) =>
              Promise.resolve({
                id: create.externalCode === 'CNTT' ? 100 : 101,
              }),
          ),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4, capacity: 5 }),
      },
      user: { findMany: jest.fn().mockResolvedValue([]) },
      account: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    const result = await service.importSectionRoster(4, [
      {
        studentCode: '231025',
        username: 'sv025',
        middleName: 'Nguyễn Văn',
        firstName: 'An',
        email: 'an.nguyen@example.edu.vn',
        dateOfBirth: '2005-01-31',
        gender: 'Nam',
        cohort: 'CTK47B',
      },
    ]);

    expect(result.createdAccountCodes).toEqual(['231025']);
    expect(result.importedCodes).toEqual(['231025']);
    expect(result.oneTimeCredentials).toHaveLength(1);
    const createCall = tx.user.create.mock.calls[0][0];
    expect(createCall.data).toMatchObject({
      code: '231025',
      role: 'participant',
      fullname: 'Nguyễn Văn An',
      email: 'an.nguyen@example.edu.vn',
      dateOfBirth: '2005-01-31',
      gender: 'Nam',
      cohort: 'CTK47B',
      unitId: 101,
      account: {
        create: {
          username: 'sv025',
          mustChangePassword: true,
        },
      },
    });
    await expect(
      bcrypt.compare(
        result.oneTimeCredentials[0].temporaryPassword,
        createCall.data.account.create.passwordHash,
      ),
    ).resolves.toBe(true);
    expect(result.oneTimeCredentials[0].temporaryPassword).not.toBe('231025');
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      timeout: 30_000,
    });
  });

  it('uses the student code as username when a new roster row has no username', async () => {
    const tx = {
      classEnrollment: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        upsert: jest.fn().mockResolvedValue({}),
      },
      user: {
        create: jest.fn().mockResolvedValue({ id: 26, code: '231026' }),
      },
    };
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4, capacity: 5 }),
      },
      user: { findMany: jest.fn().mockResolvedValue([]) },
      account: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    await service.importSectionRoster(4, [
      {
        studentCode: '231026',
        fullname: 'Trần Văn Bình',
      },
    ]);

    expect(tx.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          account: { create: expect.objectContaining({ username: '231026' }) },
          email: '231026@dlu.edu.vn',
        }),
      }),
    );
  });

  it('assigns multiple imported lecturers and stores their homeroom classes', async () => {
    let nextUserId = 40;
    const tx = {
      user: {
        create: jest.fn(async () => ({
          id: nextUserId++,
        })),
      },
      courseSectionLecturer: { upsert: jest.fn().mockResolvedValue({}) },
      courseSection: { update: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4, lecturerId: null }),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      account: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    const result = await service.importSectionRoster(4, [
      {
        studentCode: 'GV001',
        fullname: 'Lecturer One',
        cohort: 'CTK47',
      },
      {
        studentCode: 'GV002',
        fullname: 'Lecturer Two',
      },
    ]);

    expect(result.lecturersAssigned).toBe(2);
    expect(result.createdAccounts).toBe(2);
    expect(result.oneTimeCredentials).toHaveLength(2);
    expect(tx.user.create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: expect.objectContaining({
          role: 'organizer',
          homeroomClass: 'CTK47',
          account: {
            create: expect.objectContaining({ mustChangePassword: true }),
          },
        }),
      }),
    );
    expect(tx.user.create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          role: 'organizer',
          homeroomClass: null,
        }),
      }),
    );
    expect(tx.courseSectionLecturer.upsert).toHaveBeenCalledTimes(2);
    expect(tx.courseSection.update).toHaveBeenCalledTimes(1);
  });

  it('returns a row error when an explicit roster role conflicts with its code prefix', async () => {
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4, lecturerId: null }),
      },
    };
    const service = makeService(prisma);

    const result = await service.importSectionRoster(4, [
      { studentCode: '2310001', role: 'Giảng viên', row: 8 },
    ]);

    expect(result.errors).toEqual([
      {
        row: 8,
        code: 'ATTENDANCE_SESSION_ROSTER_ROLE_MISMATCH',
        reason: 'Vai trò không khớp với ký tự đầu của mã.',
      },
    ]);
  });

  it('updates an existing student profile without changing its password', async () => {
    const tx = {
      classEnrollment: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        upsert: jest.fn().mockResolvedValue({}),
      },
      user: { update: jest.fn().mockResolvedValue({ id: 26, code: '231026' }) },
      unit: {
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest
          .fn()
          .mockImplementation(
            ({ create }: { create: { externalCode: string } }) =>
              Promise.resolve({
                id: create.externalCode === 'CNTT' ? 100 : 101,
              }),
          ),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4, capacity: 5 }),
      },
      user: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 26,
            code: '231026',
            role: 'participant',
            fullname: 'Tên cũ',
            email: 'old@example.com',
            account: { username: 'sv026' },
          },
        ]),
      },
      account: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    const result = await service.importSectionRoster(4, [
      {
        studentCode: '231026',
        username: 'sv026',
        middleName: 'Trần Văn',
        firstName: 'Bình',
        email: 'binh.tran@example.edu.vn',
        dateOfBirth: '2004-07-31',
        gender: 'Nam',
        cohort: 'CTK47B',
      },
    ]);

    expect(result.importedCodes).toEqual(['231026']);
    const updateCall = tx.user.update.mock.calls[0][0];
    expect(updateCall).toEqual(
      expect.objectContaining({
        where: { id: 26 },
        data: expect.objectContaining({
          fullname: 'Trần Văn Bình',
          email: 'binh.tran@example.edu.vn',
          dateOfBirth: '2004-07-31',
          gender: 'Nam',
          cohort: 'CTK47B',
          unitId: 101,
        }),
      }),
    );
    expect(updateCall.data.account).toBeUndefined();
    expect(result.oneTimeCredentials).toEqual([]);
  });

  it('rejects a section capacity below its active enrollment count', async () => {
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({ id: 4, capacity: 5 }),
        update: jest.fn(),
      },
      classEnrollment: { count: jest.fn().mockResolvedValue(3) },
    };
    const service = makeService(prisma);

    await expect(
      service.expandCourseSectionCapacity(4, 2),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.classEnrollment.count).toHaveBeenCalledWith({
      where: { courseSectionId: 4, status: 'active' },
    });
    expect(prisma.courseSection.update).not.toHaveBeenCalled();
  });

  it('updates only an active participant profile and records a global-profile audit entry', async () => {
    const transaction = {
      classEnrollment: {
        findUnique: jest.fn().mockResolvedValue({
          status: 'active',
          user: { id: 26, role: 'participant' },
        }),
      },
      user: {
        update: jest.fn().mockResolvedValue({
          id: 26,
          code: '231026',
          fullname: 'Bình Trần',
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    };
    const service = makeService(prisma);

    await expect(
      service.updateSectionStudent(4, 26, 7, { fullname: ' Bình Trần ' }),
    ).resolves.toEqual({
      id: 26,
      code: '231026',
      fullname: 'Bình Trần',
    });
    expect(transaction.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 26 },
        data: { fullname: 'Bình Trần' },
      }),
    );
    expect(transaction.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorUserId: 7,
        action: 'COURSE_SECTION_STUDENT_PROFILE_UPDATED',
        entityId: '26',
        metadata: expect.objectContaining({
          courseSectionId: 4,
          profileScope: 'global',
        }),
      }),
    });
  });

  it('withdraws an enrollment without deleting attendance history', async () => {
    const transaction = {
      classEnrollment: {
        findUnique: jest.fn().mockResolvedValue({
          status: 'active',
          user: { code: '231026' },
        }),
        update: jest.fn().mockResolvedValue({
          courseSectionId: 4,
          userId: 26,
          status: 'withdrawn',
        }),
      },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn((callback: (tx: typeof transaction) => unknown) =>
        callback(transaction),
      ),
    };
    const service = makeService(prisma);

    await expect(service.removeSectionStudent(4, 26, 7)).resolves.toEqual({
      courseSectionId: 4,
      userId: 26,
      status: 'withdrawn',
    });
    expect(transaction.classEnrollment.update).toHaveBeenCalledWith({
      where: { courseSectionId_userId: { courseSectionId: 4, userId: 26 } },
      data: { status: 'withdrawn' },
      select: { courseSectionId: true, userId: true, status: true },
    });
    expect(transaction.auditLog.create).toHaveBeenCalled();
  });

  it('creates a course section with reusable course and academic term records', async () => {
    const createdSection = { id: 20, code: 'CNTT101-01' };
    const tx = {
      course: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 3, code: 'CNTT101' }),
      },
      academicTerm: {
        upsert: jest.fn().mockResolvedValue({ id: 8 }),
      },
      user: { findUnique: jest.fn() },
      room: { findUnique: jest.fn() },
      courseSection: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue(createdSection),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    const result = await service.createCourseSection({
      courseCode: ' CNTT101 ',
      courseName: 'Nhập môn CNTT',
      sectionCode: ' CNTT101-01 ',
      academicYear: '2026-2027',
      semester: 1,
      termName: 'Học kỳ 1 năm học 2026-2027',
      startDate: '2026-09-01',
      endDate: '2027-01-15',
      capacity: 60,
    });

    expect(result).toBe(createdSection);
    expect(tx.course.create).toHaveBeenCalledWith({
      data: { code: 'CNTT101', name: 'Nhập môn CNTT', credits: undefined },
    });
    expect(tx.academicTerm.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          academicYear_semester: { academicYear: '2026-2027', semester: 1 },
        },
      }),
    );
    expect(tx.courseSection.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          code: 'CNTT101-01',
          courseId: 3,
          termId: 8,
          capacity: 60,
        }),
      }),
    );
  });

  it('imports new course codes and reports existing and duplicate entries', async () => {
    const tx = {
      course: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([{ code: 'math101', id: 2, isActive: true }])
          .mockResolvedValueOnce([
            {
              code: 'CNTT101',
              id: 3,
              isActive: true,
              name: 'Nhập môn CNTT',
              credits: 3,
              createdAt: new Date('2026-12-12T01:00:00.000Z'),
              createdBy: { code: 'ADMIN01' },
            },
          ]),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    const result = await service.importCourses(
      [
        { code: 'CNTT101', name: 'Nhập môn CNTT', credits: 3 },
        { code: 'MATH101', name: 'Toán cao cấp 1' },
        { code: 'CNTT101', name: 'Bản ghi lặp' },
      ],
      [],
      [],
      7,
    );

    expect(result).toEqual({
      createdCodes: ['CNTT101'],
      createdCourses: [
        {
          code: 'CNTT101',
          name: 'Nhập môn CNTT',
          credits: 3,
          createdByCode: 'ADMIN01',
          createdAt: '2026-12-12T01:00:00.000Z',
        },
      ],
      existingCodes: ['MATH101'],
      duplicateCodes: ['CNTT101'],
      createdSectionCodes: [],
      existingSectionCodes: [],
      duplicateSectionCodes: [],
      preservedTermCodes: [],
      inactiveCourseCodes: [],
    });
    expect(tx.course.createMany).toHaveBeenCalledWith({
      data: [
        {
          code: 'CNTT101',
          name: 'Nhập môn CNTT',
          credits: 3,
          isActive: true,
          createdById: 7,
        },
      ],
      skipDuplicates: true,
    });
  });

  it('imports normalized courses and sections with a generated term and admin provenance', async () => {
    const tx = {
      course: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([])
          .mockResolvedValueOnce([
            {
              code: 'CT1101',
              id: 11,
              isActive: true,
              name: 'Nhập môn CNTT',
              credits: 0,
              createdAt: new Date('2026-12-12T01:00:00.000Z'),
              createdBy: { code: 'ADMIN01' },
            },
          ]),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      academicTerm: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: 21,
          isDateRangeDefault: true,
        }),
      },
      courseSection: {
        findMany: jest.fn().mockResolvedValue([]),
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    const result = await service.importCourses(
      [{ code: ' ct1101 ', name: 'Nhập môn CNTT (ghi chú)', credits: 0 }],
      [{ code: '23120CT110103', courseCode: 'ct1101', termCode: '231' }],
      [
        {
          termCode: '231',
          startDate: '2023-09-01',
          endDate: '2024-01-31',
        },
      ],
      7,
    );

    expect(result.createdCodes).toEqual(['CT1101']);
    expect(result.createdCourses).toEqual([
      {
        code: 'CT1101',
        name: 'Nhập môn CNTT',
        credits: 0,
        createdByCode: 'ADMIN01',
        createdAt: '2026-12-12T01:00:00.000Z',
      },
    ]);
    expect(result.createdSectionCodes).toEqual(['23120CT110103']);
    expect(tx.course.createMany).toHaveBeenCalledWith({
      data: [
        {
          code: 'CT1101',
          name: 'Nhập môn CNTT',
          credits: 0,
          isActive: true,
          createdById: 7,
        },
      ],
      skipDuplicates: true,
    });
    expect(tx.academicTerm.create).toHaveBeenCalledWith({
      data: {
        name: 'Học kỳ 1 - Năm học 2023-2024',
        academicYear: '2023-2024',
        semester: 1,
        startDate: new Date('2023-09-01T00:00:00.000Z'),
        endDate: new Date('2024-01-31T00:00:00.000Z'),
        isDateRangeDefault: true,
      },
      select: { id: true, isDateRangeDefault: true },
    });
    expect(tx.courseSection.createMany).toHaveBeenCalledWith({
      data: [
        {
          code: '23120CT110103',
          courseId: 11,
          termId: 21,
        },
      ],
      skipDuplicates: true,
    });
  });

  it('preserves an existing manually configured academic term during import', async () => {
    const tx = {
      course: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 11, code: 'CT1101', isActive: true }]),
      },
      academicTerm: {
        findUnique: jest.fn().mockResolvedValue({
          id: 21,
          isDateRangeDefault: false,
          startDate: new Date('2023-08-20T00:00:00.000Z'),
          endDate: new Date('2024-02-05T00:00:00.000Z'),
        }),
        update: jest.fn(),
      },
      courseSection: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ code: '23120ct110103', termId: 21 }]),
        createMany: jest.fn(),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    const result = await service.importCourses(
      [{ code: 'CT1101', name: 'Nhập môn CNTT' }],
      [{ code: '23120CT110103', courseCode: 'CT1101', termCode: '231' }],
      [
        {
          termCode: '231',
          startDate: '2023-09-01',
          endDate: '2024-01-31',
        },
      ],
      7,
    );

    expect(result.preservedTermCodes).toEqual(['231']);
    expect(result.existingSectionCodes).toEqual(['23120CT110103']);
    expect(tx.academicTerm.update).not.toHaveBeenCalled();
    expect(tx.courseSection.createMany).not.toHaveBeenCalled();
  });

  it('updates an existing term only when the admin confirms edited dates', async () => {
    const tx = {
      course: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 11, code: 'CT1101', isActive: true }]),
      },
      academicTerm: {
        findUnique: jest.fn().mockResolvedValue({
          id: 21,
          isDateRangeDefault: false,
          startDate: new Date('2023-09-01T00:00:00.000Z'),
          endDate: new Date('2024-01-31T00:00:00.000Z'),
        }),
        update: jest.fn().mockResolvedValue({
          id: 21,
          isDateRangeDefault: false,
        }),
      },
      courseSection: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ code: '23120CT110103', termId: 21 }]),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    await service.importCourses(
      [{ code: 'CT1101', name: 'Nhập môn CNTT' }],
      [{ code: '23120CT110103', courseCode: 'CT1101', termCode: '231' }],
      [
        {
          termCode: '231',
          startDate: '2023-08-15',
          endDate: '2024-02-10',
          updateExisting: true,
        },
      ],
      7,
    );

    expect(tx.academicTerm.update).toHaveBeenCalledWith({
      where: { id: 21 },
      data: {
        name: 'Học kỳ 1 - Năm học 2023-2024',
        startDate: new Date('2023-08-15T00:00:00.000Z'),
        endDate: new Date('2024-02-10T00:00:00.000Z'),
        isDateRangeDefault: false,
      },
      select: { id: true, isDateRangeDefault: true },
    });
  });

  it('saves reviewer metadata and marks an approved student present atomically', async () => {
    const attempt = {
      id: 8,
      sessionId: 12,
      userId: 31,
      result: 'REVIEW',
      deviceId: 'device-31',
      serverTimestamp: new Date('2026-09-01T08:01:00.000Z'),
      latitude: 10.1,
      longitude: 106.1,
      accuracy: 10,
      distanceToCenter: 20,
    };
    const tx = {
      attendanceAttempt: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      attendanceRecord: { upsert: jest.fn().mockResolvedValue({}) },
      attendanceHistoryEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      attendanceAttempt: { findFirst: jest.fn().mockResolvedValue(attempt) },
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    await service.reviewAttempt(
      12,
      8,
      7,
      'organizer',
      'APPROVED',
      'Đã xác minh tại lớp',
    );

    expect(tx.attendanceAttempt.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 8, sessionId: 12, result: 'REVIEW' },
        data: expect.objectContaining({
          result: 'APPROVED',
          reviewedBy: 7,
          reviewNote: 'Đã xác minh tại lớp',
        }),
      }),
    );
    expect(tx.attendanceRecord.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { sessionId_userId: { sessionId: 12, userId: 31 } },
        update: expect.objectContaining({ status: 'present', updatedBy: 7 }),
      }),
    );
    expect(tx.attendanceHistoryEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: 'REVIEW_DECISION',
          attemptResult: 'APPROVED',
          note: 'Đã xác minh tại lớp',
        }),
      }),
    );
  });

  it('marks a rejected review as absent and logs the decision', async () => {
    const attempt = {
      id: 8,
      sessionId: 12,
      userId: 31,
      result: 'REVIEW',
      deviceId: 'device-31',
      serverTimestamp: new Date('2026-09-01T08:01:00.000Z'),
      latitude: 10.1,
      longitude: 106.1,
      accuracy: 10,
      distanceToCenter: 20,
      reasons: ['LOW_LOCATION_ACCURACY'],
    };
    const tx = {
      attendanceAttempt: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      attendanceRecord: { upsert: jest.fn().mockResolvedValue({}) },
      attendanceHistoryEvent: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      attendanceAttempt: { findFirst: jest.fn().mockResolvedValue(attempt) },
      $transaction: jest.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = makeService(prisma);

    await service.reviewAttempt(
      12,
      8,
      7,
      'organizer',
      'REJECTED',
      'Vị trí không hợp lệ',
    );

    expect(tx.attendanceRecord.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { sessionId_userId: { sessionId: 12, userId: 31 } },
        update: expect.objectContaining({ status: 'absent', updatedBy: 7 }),
      }),
    );
    expect(tx.attendanceHistoryEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          eventType: 'REVIEW_DECISION',
          attemptResult: 'REJECTED',
          status: 'absent',
          note: 'Vị trí không hợp lệ',
        }),
      }),
    );
  });

  it('rejects stale review decisions to prevent double processing', async () => {
    const prisma = {
      attendanceAttempt: {
        findFirst: jest.fn().mockResolvedValue({ id: 8, result: 'APPROVED' }),
      },
      $transaction: jest.fn(),
    };
    const service = makeService(prisma);

    await expect(
      service.reviewAttempt(12, 8, 7, 'organizer', 'REJECTED', 'Đã xác minh'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('creates a timetable slot for an existing section', async () => {
    const createdSlot = {
      id: 16,
      dayOfWeek: 1,
      startMinute: 480,
      endMinute: 540,
    };
    const prisma = {
      courseSection: { findUnique: jest.fn().mockResolvedValue({ id: 4 }) },
      room: { findUnique: jest.fn() },
      timetableSlot: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue(createdSlot),
      },
    };
    const service = makeService(prisma);

    const result = await service.createTimetableSlot(4, {
      dayOfWeek: 1,
      startMinute: 480,
      endMinute: 540,
    });

    expect(result).toBe(createdSlot);
    expect(prisma.timetableSlot.create).toHaveBeenCalledWith({
      data: {
        courseSectionId: 4,
        dayOfWeek: 1,
        scheduledDate: null,
        startMinute: 480,
        endMinute: 540,
      },
      include: { room: { select: { id: true, code: true, name: true } } },
    });
  });

  it('creates a one-time timetable slot on the selected calendar date', async () => {
    const scheduledDate = new Date('2026-10-14T00:00:00.000Z');
    const createdSlot = {
      id: 17,
      dayOfWeek: 3,
      scheduledDate,
      startMinute: 600,
      endMinute: 660,
    };
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({
          id: 4,
          roomId: null,
          term: {
            startDate: new Date('2026-09-01T00:00:00.000Z'),
            endDate: new Date('2027-01-15T00:00:00.000Z'),
          },
        }),
      },
      room: { findUnique: jest.fn() },
      timetableSlot: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue(createdSlot),
      },
    };
    const service = makeService(prisma);

    const result = await service.createTimetableSlot(4, {
      scheduledDate: '2026-10-14',
      startMinute: 600,
      endMinute: 660,
    });

    expect(result).toBe(createdSlot);
    expect(prisma.timetableSlot.create).toHaveBeenCalledWith({
      data: {
        courseSectionId: 4,
        dayOfWeek: 3,
        scheduledDate,
        startMinute: 600,
        endMinute: 660,
      },
      include: { room: { select: { id: true, code: true, name: true } } },
    });
  });

  it('allows same-time one-time slots on different calendar dates', async () => {
    const scheduledDate = new Date('2026-10-14T00:00:00.000Z');
    const prisma = {
      courseSection: {
        findUnique: jest.fn().mockResolvedValue({
          id: 4,
          roomId: null,
          term: {
            startDate: new Date('2026-09-01T00:00:00.000Z'),
            endDate: new Date('2027-01-15T00:00:00.000Z'),
          },
        }),
      },
      room: { findUnique: jest.fn() },
      timetableSlot: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 18,
            courseSectionId: 4,
            roomId: null,
            scheduledDate: new Date('2026-10-15T00:00:00.000Z'),
            courseSection: { roomId: null },
          },
        ]),
        create: jest.fn().mockResolvedValue({ id: 19 }),
      },
    };
    const service = makeService(prisma);

    await expect(
      service.createTimetableSlot(4, {
        scheduledDate: '2026-10-14',
        startMinute: 600,
        endMinute: 660,
      }),
    ).resolves.toEqual({ id: 19 });
    expect(prisma.timetableSlot.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ scheduledDate }),
      }),
    );
  });

  it('rejects overlapping timetable slots in the same section and day', async () => {
    const prisma = {
      courseSection: { findUnique: jest.fn().mockResolvedValue({ id: 4 }) },
      room: { findUnique: jest.fn() },
      timetableSlot: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 15,
            courseSectionId: 4,
            roomId: null,
            courseSection: { roomId: null },
          },
        ]),
        create: jest.fn(),
      },
    };
    const service = makeService(prisma);

    await expect(
      service.createTimetableSlot(4, {
        dayOfWeek: 1,
        startMinute: 510,
        endMinute: 570,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.timetableSlot.create).not.toHaveBeenCalled();
  });

  it('prevents deleting timetable slots already referenced by attendance sessions', async () => {
    const prisma = {
      timetableSlot: {
        findFirst: jest.fn().mockResolvedValue({
          id: 16,
          _count: { attendanceSessions: 1 },
        }),
        delete: jest.fn(),
      },
    };
    const service = makeService(prisma);

    await expect(service.deleteTimetableSlot(4, 16)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prisma.timetableSlot.delete).not.toHaveBeenCalled();
  });
});
