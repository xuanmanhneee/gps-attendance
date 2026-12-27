import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import type { ImportSectionStudentDto } from './dto/import-section-roster.dto';
import { AttendanceSessionsService } from './attendance-sessions.service';
import { AttendanceRecordsService } from '../attendance-record/attendance-records.service';
import { UsersService } from '../users/users.service';
import { AttendanceSession } from './attendance-session.model';
import { AttendanceRecord } from '../attendance-record/attendance-record.model';
import { User } from '../users/user.model';
import {
  AttendanceSessionResponse,
  AttendanceSessionLiveSnapshot,
  AttendanceSessionDetailResponse,
  AttendanceAttemptDto,
  AttendanceHistoryEventDto,
  AttendanceReviewDecision,
  LecturerAttendanceAnalytics,
  AttendanceAbsenceStatisticsResponse,
  MyAttendanceSessionResponse,
  AttendanceSessionErrorCode,
} from '@gps-attendance/shared';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../common/database/prisma.service';
import { GeoService } from '../geo/geo.service';

// Mỗi batch tối đa 50.000 bind parameters, thấp hơn giới hạn 65.535 của PostgreSQL.
const REGISTERED_DEVICE_LOOKUP_BATCH_SIZE = 25_000;
const MAX_COURSE_SECTION_CAPACITY = 10_000;

const FACULTY_BY_COHORT_PREFIX: Record<string, { code: string; name: string }> =
  {
    CTK: { code: 'CNTT', name: 'Khoa Công nghệ Thông tin' },
    CNTT: { code: 'CNTT', name: 'Khoa Công nghệ Thông tin' },
    SPK: { code: 'SPK', name: 'Khoa Sư phạm' },
  };

const resolveFacultyFromCohort = (cohort: string | null) => {
  const prefix = cohort
    ?.trim()
    .match(/^[a-z]+/i)?.[0]
    .toUpperCase();
  return (
    (prefix ? FACULTY_BY_COHORT_PREFIX[prefix] : undefined) ?? {
      code: null,
      name: 'Chưa phân khoa',
    }
  );
};

type CourseImportTermInput = {
  termCode: string;
  startDate: string;
  endDate: string;
  updateExisting?: boolean;
};

type CourseImportSectionInput = {
  code: string;
  courseCode: string;
  termCode: string;
};

const getCourseImportTerm = (termCode: string) => {
  const match = termCode.match(/^(\d{2})([1-3])$/);
  if (!match) return undefined;
  const startYear = 2000 + Number(match[1]);
  const endYear = startYear + 1;
  const semester = Number(match[2]);
  let startDate: string;
  let endDate: string;
  let termName: string;
  if (semester === 1) {
    startDate = `${startYear}-09-01`;
    endDate = `${endYear}-01-31`;
    termName = `Học kỳ 1 - Năm học ${startYear}-${endYear}`;
  } else if (semester === 2) {
    startDate = `${endYear}-02-01`;
    endDate = `${endYear}-06-30`;
    termName = `Học kỳ 2 - Năm học ${startYear}-${endYear}`;
  } else {
    startDate = `${endYear}-07-01`;
    endDate = `${endYear}-08-31`;
    termName = `Học kỳ Hè - Năm học ${startYear}-${endYear}`;
  }
  return {
    academicYear: `${startYear}-${endYear}`,
    semester,
    termName,
    defaultStartDate: startDate,
    defaultEndDate: endDate,
  };
};

const toDatabaseDate = (value: string): Date => {
  const dateOnly = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) {
    throw new BadRequestException({
      code: AttendanceSessionErrorCode.COURSE_IMPORT_INVALID_PLAN,
      message: 'Ngày học kỳ phải có định dạng YYYY-MM-DD.',
    });
  }
  const date = new Date(`${dateOnly}T00:00:00.000Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== dateOnly
  ) {
    throw new BadRequestException({
      code: AttendanceSessionErrorCode.COURSE_IMPORT_INVALID_PLAN,
      message: 'Ngày học kỳ không hợp lệ.',
    });
  }
  return date;
};

type RegisteredDeviceAttemptPair = {
  userId: number;
  deviceId: string;
};

type RegisteredDeviceLookupBatch = {
  userIds: number[];
  deviceIds: string[];
};

type RosterRole = 'participant' | 'organizer';

const normalizeRosterRole = (value: string): RosterRole | undefined => {
  const normalized = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .trim()
    .toLowerCase();
  if (['sv', 'sinh vien', 'student', 'participant'].includes(normalized)) {
    return 'participant';
  }
  if (['gv', 'giang vien', 'lecturer', 'organizer'].includes(normalized)) {
    return 'organizer';
  }
  return undefined;
};

const inferRosterRole = (code: string): RosterRole | undefined => {
  if (/^\d/.test(code)) return 'participant';
  if (/^[A-Za-z]/.test(code)) return 'organizer';
  return undefined;
};

const isValidRosterDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
};

export function createRegisteredDeviceLookupBatches(
  attempts: readonly RegisteredDeviceAttemptPair[],
): RegisteredDeviceLookupBatch[] {
  const uniquePairs = new Map(
    attempts.map((attempt) => [
      `${attempt.userId}:${attempt.deviceId}`,
      { userId: attempt.userId, deviceId: attempt.deviceId },
    ]),
  );
  const pairs = [...uniquePairs.values()];
  const batches: RegisteredDeviceLookupBatch[] = [];

  for (
    let start = 0;
    start < pairs.length;
    start += REGISTERED_DEVICE_LOOKUP_BATCH_SIZE
  ) {
    const batch = pairs.slice(
      start,
      start + REGISTERED_DEVICE_LOOKUP_BATCH_SIZE,
    );
    batches.push({
      userIds: [...new Set(batch.map((pair) => pair.userId))],
      deviceIds: [...new Set(batch.map((pair) => pair.deviceId))],
    });
  }

  return batches;
}

@Injectable()
export class AttendanceSessionQueryService {
  constructor(
    private readonly attendanceSessionsService: AttendanceSessionsService,
    private readonly attendanceRecordsService: AttendanceRecordsService,
    private readonly usersService: UsersService,
    private readonly prisma: PrismaService,
    private readonly geoService?: GeoService,
  ) {}

  async getTeachingSections(lecturerId: number, isAdmin = false) {
    const sections = await this.prisma.courseSection.findMany({
      where: {
        ...(isAdmin
          ? {}
          : {
              OR: [
                { lecturerId },
                { lecturers: { some: { userId: lecturerId } } },
              ],
            }),
        course: { isActive: true },
      },
      include: {
        course: { select: { code: true, name: true } },
        lecturer: { select: { id: true, code: true, fullname: true } },
        lecturers: {
          select: {
            user: { select: { id: true, code: true, fullname: true } },
          },
        },
        term: {
          select: {
            name: true,
            academicYear: true,
            semester: true,
            startDate: true,
            endDate: true,
          },
        },
        room: { include: { registryBuilding: true } },
        timetable: {
          orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }],
          include: { room: { include: { registryBuilding: true } } },
        },
        enrollments: {
          where: { status: 'active' },
          select: { userId: true },
        },
      },
      orderBy: [{ code: 'asc' }],
    });
    const sectionIds = sections.map((section) => section.id);
    const completedSessionCounts = sectionIds.length
      ? await this.prisma.attendanceSession.groupBy({
          by: ['courseSectionId'],
          where: {
            courseSectionId: { in: sectionIds },
            status: { not: 'cancelled' },
            OR: [{ status: 'closed' }, { closeAt: { lte: new Date() } }],
          },
          _count: { _all: true },
        })
      : [];
    const completedCountBySection = new Map(
      completedSessionCounts.map(({ courseSectionId, _count }) => [
        courseSectionId,
        _count._all,
      ]),
    );

    const toRoom = (room: (typeof sections)[number]['room']) =>
      room
        ? {
            id: room.id,
            code: room.code,
            name: room.name,
            floor: room.floor,
            status: room.status,
            building: room.registryBuilding
              ? {
                  id: room.registryBuilding.id,
                  code: room.registryBuilding.code,
                  name: room.registryBuilding.name,
                  type: room.registryBuilding.type,
                  status: room.registryBuilding.status,
                  verified: room.registryBuilding.verified,
                  latitude: Number(room.registryBuilding.latitude),
                  longitude: Number(room.registryBuilding.longitude),
                  geofenceRadius:
                    room.registryBuilding.geofenceRadius === null
                      ? null
                      : Number(room.registryBuilding.geofenceRadius),
                  gpsAccuracyThreshold:
                    room.registryBuilding.gpsAccuracyThreshold === null
                      ? null
                      : Number(room.registryBuilding.gpsAccuracyThreshold),
                }
              : null,
          }
        : null;

    return sections.map((section) => ({
      id: section.id,
      code: section.code,
      course: section.course,
      lecturerName: section.lecturer?.fullname ?? null,
      lecturerCode: section.lecturer?.code ?? null,
      lecturers: [
        ...(section.lecturer
          ? [
              {
                id: section.lecturer.id,
                code: section.lecturer.code,
                fullname: section.lecturer.fullname,
              },
            ]
          : []),
        ...section.lecturers
          .map(({ user }) => user)
          .filter(
            (lecturer, index, lecturers) =>
              lecturers.findIndex(({ id }) => id === lecturer.id) === index &&
              lecturer.id !== section.lecturer?.id,
          ),
      ],
      term: section.term,
      allowOrganizerDeviceTrust: section.allowOrganizerDeviceTrust,
      room: toRoom(section.room),
      activeEnrollmentCount: section.enrollments.length,
      taughtSessionCount: completedCountBySection.get(section.id) ?? 0,
      timetable: section.timetable.map((slot) => ({
        id: slot.id,
        dayOfWeek: slot.dayOfWeek,
        scheduledDate: slot.scheduledDate?.toISOString().slice(0, 10) ?? null,
        startMinute: slot.startMinute,
        endMinute: slot.endMinute,
        room: toRoom(slot.room),
      })),
    }));
  }

  async getParticipantCohorts(): Promise<string[]> {
    const users = await this.prisma.user.findMany({
      where: { role: 'participant', cohort: { not: null } },
      select: { cohort: true },
      distinct: ['cohort'],
    });
    const cohorts = new Map<string, string>();
    for (const { cohort } of users) {
      const label = cohort?.trim();
      if (label) cohorts.set(label.toLocaleUpperCase(), label);
    }
    return [...cohorts.values()].sort((left, right) =>
      left.localeCompare(right, 'vi', { numeric: true, sensitivity: 'base' }),
    );
  }

  async getCourseSectionCreationOptions() {
    const [lecturers, rooms, courses, terms] = await Promise.all([
      this.prisma.user.findMany({
        where: { role: 'organizer' },
        select: { id: true, code: true, fullname: true },
        orderBy: { fullname: 'asc' },
      }),
      this.prisma.room.findMany({
        where: { status: 'ACTIVE' },
        select: { id: true, code: true, name: true },
        orderBy: { code: 'asc' },
      }),
      this.prisma.course.findMany({
        where: { isActive: true },
        select: { id: true, code: true, name: true, credits: true },
        orderBy: { code: 'asc' },
      }),
      this.prisma.academicTerm.findMany({
        select: {
          academicYear: true,
          semester: true,
          name: true,
          startDate: true,
          endDate: true,
          isDateRangeDefault: true,
        },
        orderBy: [{ academicYear: 'desc' }, { semester: 'desc' }],
      }),
    ]);
    return { lecturers, rooms, courses, terms };
  }

  async importCourses(
    input: Array<{ code: string; name?: string; credits?: number }>,
    sectionInput: CourseImportSectionInput[],
    termInput: CourseImportTermInput[],
    actorUserId: number,
  ) {
    const seen = new Set<string>();
    const duplicateCodes: string[] = [];
    const uniqueCourses: Array<{
      code: string;
      name: string;
      credits?: number;
    }> = [];
    for (const item of input) {
      const code = item.code.trim().toUpperCase();
      if (!code) continue;
      if (seen.has(code)) {
        duplicateCodes.push(code);
        continue;
      }
      seen.add(code);
      const name = item.name?.replace(/\s*\([^)]*\)\s*$/, '').trim();
      uniqueCourses.push({
        code,
        name: name || code,
        ...(item.credits !== undefined ? { credits: item.credits } : {}),
      });
    }
    if (uniqueCourses.length === 0) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.COURSE_IMPORT_INVALID_PLAN,
        message: 'Danh sách không có mã học phần hợp lệ.',
      });
    }

    const termByCode = new Map<string, CourseImportTermInput>();
    for (const term of termInput) {
      const termCode = term.termCode.trim();
      if (!getCourseImportTerm(termCode)) {
        throw new BadRequestException({
          code: AttendanceSessionErrorCode.COURSE_IMPORT_INVALID_PLAN,
          message: `Mã học kỳ ${termCode} không hợp lệ.`,
        });
      }
      if (termByCode.has(termCode)) {
        throw new BadRequestException({
          code: AttendanceSessionErrorCode.COURSE_IMPORT_INVALID_PLAN,
          message: `Mã học kỳ ${termCode} bị lặp trong dữ liệu gửi lên.`,
        });
      }
      termByCode.set(termCode, term);
    }

    const seenSections = new Set<string>();
    const duplicateSectionCodes: string[] = [];
    const uniqueSections: CourseImportSectionInput[] = [];
    for (const section of sectionInput) {
      const normalizedSection = {
        code: section.code.trim().toUpperCase(),
        courseCode: section.courseCode.trim().toUpperCase(),
        termCode: section.termCode.trim(),
      };
      if (
        !normalizedSection.code ||
        !normalizedSection.courseCode ||
        !termByCode.has(normalizedSection.termCode)
      ) {
        throw new BadRequestException({
          code: AttendanceSessionErrorCode.COURSE_IMPORT_INVALID_PLAN,
          message: 'Lớp học phần phải có mã môn và học kỳ tương ứng.',
        });
      }
      const sectionKey = `${normalizedSection.termCode}:${normalizedSection.code}`;
      if (seenSections.has(sectionKey)) {
        duplicateSectionCodes.push(normalizedSection.code);
        continue;
      }
      seenSections.add(sectionKey);
      uniqueSections.push(normalizedSection);
    }

    return this.prisma.$transaction(async (transaction) => {
      const existing = await transaction.course.findMany({
        where: {
          code: {
            in: uniqueCourses.map((course) => course.code),
            mode: 'insensitive',
          },
        },
        select: {
          code: true,
          id: true,
          isActive: true,
          name: true,
          credits: true,
          createdAt: true,
          createdBy: { select: { code: true } },
        },
      });
      const existingCodes = new Set(
        existing.map((course) => course.code.toUpperCase()),
      );
      const newCourses = uniqueCourses.filter(
        (course) => !existingCodes.has(course.code),
      );

      if (newCourses.length > 0) {
        await transaction.course.createMany({
          data: newCourses.map((course) => ({
            ...course,
            isActive: true,
            createdById: actorUserId,
          })),
          skipDuplicates: true,
        });
      }

      const courseRecords =
        newCourses.length > 0
          ? await transaction.course.findMany({
              where: {
                code: {
                  in: uniqueCourses.map((course) => course.code),
                  mode: 'insensitive',
                },
              },
              select: {
                code: true,
                id: true,
                isActive: true,
                name: true,
                credits: true,
                createdAt: true,
                createdBy: { select: { code: true } },
              },
            })
          : existing;
      const newCourseCodes = new Set(newCourses.map((course) => course.code));
      const createdCourses = courseRecords.filter((course) =>
        newCourseCodes.has(course.code.toUpperCase()),
      );
      const coursesByCode = new Map(
        courseRecords.map((course) => [course.code.toUpperCase(), course]),
      );
      const inactiveCourseCodes = new Set<string>();
      const importableSections = uniqueSections.filter((section) => {
        const course = coursesByCode.get(section.courseCode);
        if (!course) {
          throw new BadRequestException({
            code: AttendanceSessionErrorCode.COURSE_IMPORT_INVALID_PLAN,
            message: `Không tìm thấy môn gốc ${section.courseCode} cho lớp ${section.code}.`,
          });
        }
        if (!course.isActive) {
          inactiveCourseCodes.add(section.courseCode);
          return false;
        }
        return true;
      });

      const termRecords = new Map<
        string,
        { id: number; isDateRangeDefault: boolean }
      >();
      const preservedTermCodes: string[] = [];
      for (const [termCode, term] of termByCode) {
        const decoded = getCourseImportTerm(termCode);
        if (!decoded) {
          throw new BadRequestException({
            code: AttendanceSessionErrorCode.COURSE_IMPORT_INVALID_PLAN,
            message: `Mã học kỳ ${termCode} không hợp lệ.`,
          });
        }
        const startDate = toDatabaseDate(term.startDate);
        const endDate = toDatabaseDate(term.endDate);
        if (endDate < startDate) {
          throw new BadRequestException({
            code: AttendanceSessionErrorCode.COURSE_IMPORT_INVALID_PLAN,
            message: `Ngày kết thúc học kỳ ${termCode} phải sau ngày bắt đầu.`,
          });
        }
        const isDateRangeDefault =
          term.startDate.slice(0, 10) === decoded.defaultStartDate &&
          term.endDate.slice(0, 10) === decoded.defaultEndDate;
        const where = {
          academicYear_semester: {
            academicYear: decoded.academicYear,
            semester: decoded.semester,
          },
        };
        const existingTerm = await transaction.academicTerm.findUnique({
          where,
          select: {
            id: true,
            isDateRangeDefault: true,
            startDate: true,
            endDate: true,
          },
        });
        let savedTerm: { id: number; isDateRangeDefault: boolean };
        if (!existingTerm) {
          savedTerm = await transaction.academicTerm.create({
            data: {
              name: decoded.termName,
              academicYear: decoded.academicYear,
              semester: decoded.semester,
              startDate,
              endDate,
              isDateRangeDefault,
            },
            select: { id: true, isDateRangeDefault: true },
          });
        } else if (term.updateExisting) {
          savedTerm = await transaction.academicTerm.update({
            where: { id: existingTerm.id },
            data: {
              name: decoded.termName,
              startDate,
              endDate,
              isDateRangeDefault,
            },
            select: { id: true, isDateRangeDefault: true },
          });
        } else if (
          existingTerm.isDateRangeDefault &&
          startDate < existingTerm.startDate
        ) {
          savedTerm = await transaction.academicTerm.update({
            where: { id: existingTerm.id },
            data: {
              startDate,
              isDateRangeDefault,
            },
            select: { id: true, isDateRangeDefault: true },
          });
        } else {
          savedTerm = existingTerm;
          if (!existingTerm.isDateRangeDefault) {
            preservedTermCodes.push(termCode);
          }
        }
        termRecords.set(termCode, savedTerm);
      }

      const sectionsWithTerms = importableSections.map((section) => {
        const course = coursesByCode.get(section.courseCode);
        const term = termRecords.get(section.termCode);
        if (!course || !term) {
          throw new BadRequestException({
            code: AttendanceSessionErrorCode.COURSE_IMPORT_INVALID_PLAN,
            message: `Không thể liên kết lớp ${section.code} với môn học và học kỳ.`,
          });
        }
        return { ...section, courseId: course.id, termId: term.id };
      });
      const existingSections =
        sectionsWithTerms.length > 0
          ? await transaction.courseSection.findMany({
              where: {
                termId: {
                  in: [
                    ...new Set(
                      sectionsWithTerms.map((section) => section.termId),
                    ),
                  ],
                },
                code: {
                  in: [
                    ...new Set(
                      sectionsWithTerms.map((section) => section.code),
                    ),
                  ],
                  mode: 'insensitive',
                },
              },
              select: { code: true, termId: true },
            })
          : [];
      const existingSectionKeys = new Set(
        existingSections.map(
          (section) => `${section.termId}:${section.code.toUpperCase()}`,
        ),
      );
      const newSections = sectionsWithTerms.filter(
        (section) =>
          !existingSectionKeys.has(
            `${section.termId}:${section.code.toUpperCase()}`,
          ),
      );
      if (newSections.length > 0) {
        await transaction.courseSection.createMany({
          data: newSections.map(({ code, courseId, termId }) => ({
            code,
            courseId,
            termId,
          })),
          skipDuplicates: true,
        });
      }

      return {
        createdCodes: newCourses.map((course) => course.code),
        createdCourses: createdCourses.map((course) => ({
          code: course.code,
          name: course.name,
          credits: course.credits,
          createdByCode: course.createdBy?.code ?? null,
          createdAt: course.createdAt.toISOString(),
        })),
        existingCodes: uniqueCourses
          .filter((course) => existingCodes.has(course.code))
          .map((course) => course.code),
        duplicateCodes,
        createdSectionCodes: newSections.map((section) => section.code),
        existingSectionCodes: sectionsWithTerms
          .filter((section) =>
            existingSectionKeys.has(
              `${section.termId}:${section.code.toUpperCase()}`,
            ),
          )
          .map((section) => section.code),
        duplicateSectionCodes,
        preservedTermCodes,
        inactiveCourseCodes: [...inactiveCourseCodes],
      };
    });
  }

  async createCourseSection(
    input: {
      courseCode: string;
      courseName: string;
      sectionCode: string;
      credits?: number;
      academicYear: string;
      semester: number;
      termName: string;
      startDate: string;
      endDate: string;
      lecturerId?: number;
      roomId?: number;
      capacity?: number;
    },
    actorUserId?: number,
  ) {
    const courseCode = input.courseCode.trim();
    const courseName = input.courseName.trim();
    const sectionCode = input.sectionCode.trim();
    const academicYear = input.academicYear.trim();
    const termName = input.termName.trim();
    const startDate = new Date(input.startDate);
    const endDate = new Date(input.endDate);
    if (endDate < startDate) {
      throw new BadRequestException(
        'Ngày kết thúc học kỳ phải sau ngày bắt đầu.',
      );
    }

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const existingCourse = await transaction.course.findUnique({
          where: { code: courseCode },
        });
        if (existingCourse && !existingCourse.isActive) {
          throw new ConflictException(
            'Mã học phần này thuộc môn học đã ngừng hoạt động.',
          );
        }
        const course =
          existingCourse ??
          (await transaction.course.create({
            data: {
              code: courseCode,
              name: courseName,
              credits: input.credits,
              ...(actorUserId !== undefined
                ? { createdById: actorUserId }
                : {}),
            },
          }));

        const term = await transaction.academicTerm.upsert({
          where: {
            academicYear_semester: { academicYear, semester: input.semester },
          },
          update: {},
          create: {
            name: termName,
            academicYear,
            semester: input.semester,
            startDate,
            endDate,
          },
        });

        if (input.lecturerId !== undefined) {
          const lecturer = await transaction.user.findUnique({
            where: { id: input.lecturerId },
            select: { role: true },
          });
          if (!lecturer || lecturer.role !== 'organizer') {
            throw new BadRequestException('Giảng viên được chọn không hợp lệ.');
          }
        }
        if (input.roomId !== undefined) {
          const room = await transaction.room.findUnique({
            where: { id: input.roomId },
            select: { status: true },
          });
          if (!room || room.status !== 'ACTIVE') {
            throw new BadRequestException(
              'Phòng học được chọn không hợp lệ hoặc đã ngừng sử dụng.',
            );
          }
        }

        const existingSection = await transaction.courseSection.findUnique({
          where: { termId_code: { termId: term.id, code: sectionCode } },
          select: { id: true },
        });
        if (existingSection) {
          throw new ConflictException(
            'Mã lớp học phần đã tồn tại trong học kỳ này.',
          );
        }

        return transaction.courseSection.create({
          data: {
            code: sectionCode,
            courseId: course.id,
            termId: term.id,
            lecturerId: input.lecturerId,
            roomId: input.roomId,
            capacity: input.capacity,
          },
          include: {
            course: { select: { code: true, name: true } },
            term: {
              select: { name: true, academicYear: true, semester: true },
            },
            lecturer: { select: { id: true, fullname: true } },
            room: { select: { id: true, code: true, name: true } },
          },
        });
      });
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Mã lớp học phần đã tồn tại trong học kỳ này.',
        );
      }
      throw error;
    }
  }

  async getSectionRoster(
    sectionId: number,
    user?: { userId: number; role: string },
  ) {
    const section = await this.prisma.courseSection.findUnique({
      where: { id: sectionId },
      select: {
        id: true,
        code: true,
        capacity: true,
        lecturerId: true,
        course: { select: { code: true, name: true } },
        term: { select: { name: true, academicYear: true, semester: true } },
        lecturer: {
          select: { id: true, code: true, fullname: true, homeroomClass: true },
        },
        lecturers: {
          select: {
            user: {
              select: {
                id: true,
                code: true,
                fullname: true,
                homeroomClass: true,
              },
            },
          },
        },
      },
    });
    if (!section) {
      throw new NotFoundException('Không tìm thấy lớp học phần.');
    }
    if (
      user &&
      user.role !== 'admin' &&
      section.lecturerId !== user.userId &&
      !(section.lecturers ?? []).some(
        ({ user: lecturer }) => lecturer.id === user.userId,
      )
    ) {
      throw new ForbiddenException(
        'Bạn không được phân công giảng dạy lớp học phần này.',
      );
    }

    const enrollments = await this.prisma.classEnrollment.findMany({
      where: { courseSectionId: sectionId, status: 'active' },
      include: {
        user: {
          select: {
            id: true,
            code: true,
            fullname: true,
            email: true,
            dateOfBirth: true,
            gender: true,
            cohort: true,
            academicYear: true,
            studyMode: true,
          },
        },
      },
      orderBy: { user: { code: 'asc' } },
    });

    const lecturers = new Map(
      (section.lecturers ?? []).map(({ user: lecturer }) => [
        lecturer.id,
        lecturer,
      ]),
    );
    if (section.lecturer) lecturers.set(section.lecturer.id, section.lecturer);
    return {
      section: { ...section, lecturers: [...lecturers.values()] },
      students: enrollments.map(({ user, enrolledAt }) => ({
        id: user.id,
        code: user.code,
        fullname: user.fullname,
        email: user.email,
        dateOfBirth: user.dateOfBirth ?? null,
        gender: user.gender ?? null,
        cohort: user.cohort ?? null,
        academicYear: user.academicYear ?? null,
        studyMode: user.studyMode ?? null,
        enrolledAt: enrolledAt.toISOString(),
      })),
    };
  }

  async setCourseSectionLecturers(
    sectionId: number,
    lecturerIds: number[],
  ) {
    const uniqueLecturerIds = [...new Set(lecturerIds)];

    return this.prisma.$transaction(async (transaction) => {
      const section = await transaction.courseSection.findUnique({
        where: { id: sectionId },
        select: { id: true },
      });
      if (!section) {
        throw new NotFoundException({
          code: AttendanceSessionErrorCode.SECTION_NOT_FOUND,
          message: 'Không tìm thấy lớp học phần.',
        });
      }

      const lecturers = uniqueLecturerIds.length
        ? await transaction.user.findMany({
            where: {
              id: { in: uniqueLecturerIds },
              role: 'organizer',
            },
            select: { id: true, code: true, fullname: true },
          })
        : [];
      if (lecturers.length !== uniqueLecturerIds.length) {
        throw new BadRequestException({
          code: AttendanceSessionErrorCode.INVALID_SECTION_LECTURER_ASSIGNMENT,
          message:
            'Một hoặc nhiều tài khoản được chọn không phải giảng viên hợp lệ.',
        });
      }

      await transaction.courseSectionLecturer.deleteMany({
        where: {
          courseSectionId: sectionId,
          ...(uniqueLecturerIds.length
            ? { userId: { notIn: uniqueLecturerIds } }
            : {}),
        },
      });
      if (uniqueLecturerIds.length) {
        await transaction.courseSectionLecturer.createMany({
          data: uniqueLecturerIds.map((userId) => ({
            courseSectionId: sectionId,
            userId,
          })),
          skipDuplicates: true,
        });
      }
      await transaction.courseSection.update({
        where: { id: sectionId },
        data: { lecturerId: uniqueLecturerIds[0] ?? null },
      });

      return {
        id: sectionId,
        lecturerIds: uniqueLecturerIds,
        lecturers,
      };
    });
  }

  async getSectionOverview(sectionId: number) {
    const section = await this.prisma.courseSection.findUnique({
      where: { id: sectionId },
      select: {
        id: true,
        code: true,
        lecturerId: true,
        allowOrganizerDeviceTrust: true,
        course: { select: { code: true, name: true } },
        term: {
          select: {
            name: true,
            academicYear: true,
            semester: true,
            startDate: true,
            endDate: true,
          },
        },
        enrollments: {
          where: { status: 'active' },
          orderBy: { user: { code: 'asc' } },
          select: {
            enrolledAt: true,
            user: {
              select: {
                id: true,
                code: true,
                fullname: true,
                email: true,
                cohort: true,
              },
            },
          },
        },
        attendanceSessions: {
          orderBy: { openAt: 'desc' },
          select: {
            id: true,
            title: true,
            openAt: true,
            closeAt: true,
            status: true,
            createdBy: true,
          },
        },
      },
    });
    if (!section) {
      throw new NotFoundException('Không tìm thấy lớp học phần.');
    }

    const now = new Date();
    const completedSessions = section.attendanceSessions.filter(
      (session) =>
        session.status !== 'cancelled' &&
        (session.status === 'closed' || session.closeAt <= now),
    );
    const sectionSessionIds = section.attendanceSessions.map(
      (session) => session.id,
    );
    const completedSessionIds = completedSessions.map((session) => session.id);
    const studentIds = section.enrollments.map(({ user }) => user.id);
    const sessionCreatorIds = [
      ...new Set(section.attendanceSessions.map(({ createdBy }) => createdBy)),
    ];
    const [
      studentStatusCounts,
      sessionStatusCounts,
      absentRecords,
      sessionCreators,
    ] =
      await Promise.all([
        completedSessionIds.length && studentIds.length
          ? this.prisma.attendanceRecord.groupBy({
              by: ['userId', 'status'],
              where: {
                sessionId: { in: completedSessionIds },
                userId: { in: studentIds },
              },
              _count: { _all: true },
            })
          : Promise.resolve([]),
        sectionSessionIds.length
          ? this.prisma.attendanceRecord.groupBy({
              by: ['sessionId', 'status'],
              where: { sessionId: { in: sectionSessionIds } },
              _count: { _all: true },
            })
          : Promise.resolve([]),
        completedSessionIds.length && studentIds.length
          ? this.prisma.attendanceRecord.findMany({
              where: {
                sessionId: { in: completedSessionIds },
                userId: { in: studentIds },
                status: 'absent',
              },
              select: {
                sessionId: true,
                userId: true,
                session: {
                  select: {
                    title: true,
                    openAt: true,
                    timetableSlot: {
                      select: { startMinute: true, endMinute: true },
                    },
                  },
                },
              },
              orderBy: { session: { openAt: 'desc' } },
            })
          : Promise.resolve([]),
        sessionCreatorIds.length
          ? this.prisma.user.findMany({
              where: { id: { in: sessionCreatorIds } },
              select: { id: true, code: true },
            })
          : Promise.resolve([]),
      ]);
    const sessionCreatorCodeById = new Map<number, string>();
    for (const creator of sessionCreators) {
      sessionCreatorCodeById.set(creator.id, creator.code);
    }

    const noteBySessionUser = await this.loadLatestNotesBySessionUser(
      absentRecords.map((record) => ({
        sessionId: record.sessionId,
        userId: record.userId,
      })),
    );
    const formatPeriod = (startMinute: number, endMinute: number) => {
      const formatTime = (minute: number) =>
        `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(
          minute % 60,
        ).padStart(2, '0')}`;
      return `${formatTime(startMinute)}–${formatTime(endMinute)}`;
    };
    const absentSessionsByStudent = new Map<
      number,
      Array<{
        sessionId: number;
        title: string;
        openAt: string;
        periodLabel: string | null;
        note: string | null;
      }>
    >();
    for (const record of absentRecords) {
      const slot = record.session.timetableSlot;
      const list = absentSessionsByStudent.get(record.userId) ?? [];
      list.push({
        sessionId: record.sessionId,
        title: record.session.title,
        openAt: record.session.openAt.toISOString(),
        periodLabel: slot
          ? formatPeriod(slot.startMinute, slot.endMinute)
          : null,
        note:
          noteBySessionUser.get(`${record.sessionId}:${record.userId}`) ?? null,
      });
      absentSessionsByStudent.set(record.userId, list);
    }

    const countsForStatuses = () => ({
      presentCount: 0,
      lateCount: 0,
      absentCount: 0,
      excusedCount: 0,
    });
    const studentCounts = new Map<
      number,
      ReturnType<typeof countsForStatuses>
    >();
    for (const { userId, status, _count } of studentStatusCounts) {
      const counts = studentCounts.get(userId) ?? countsForStatuses();
      if (status === 'present') counts.presentCount = _count._all;
      if (status === 'late') counts.lateCount = _count._all;
      if (status === 'absent') counts.absentCount = _count._all;
      if (status === 'excused') counts.excusedCount = _count._all;
      studentCounts.set(userId, counts);
    }

    const sessionCounts = new Map<
      number,
      ReturnType<typeof countsForStatuses>
    >();
    for (const { sessionId, status, _count } of sessionStatusCounts) {
      const counts = sessionCounts.get(sessionId) ?? countsForStatuses();
      if (status === 'present') counts.presentCount = _count._all;
      if (status === 'late') counts.lateCount = _count._all;
      if (status === 'absent') counts.absentCount = _count._all;
      if (status === 'excused') counts.excusedCount = _count._all;
      sessionCounts.set(sessionId, counts);
    }

    return {
      section: {
        id: section.id,
        code: section.code,
        lecturerId: section.lecturerId,
        course: section.course,
        term: section.term,
        allowOrganizerDeviceTrust: section.allowOrganizerDeviceTrust,
      },
      taughtSessionCount: completedSessions.length,
      sessions: section.attendanceSessions.map((session) => {
        const counts = sessionCounts.get(session.id) ?? countsForStatuses();
        return {
          id: session.id,
          title: session.title,
          status:
            session.status === 'cancelled'
              ? 'cancelled'
              : now < session.openAt
                ? 'pending'
                : now <= session.closeAt
                  ? 'open'
                  : 'closed',
          createdByCode: sessionCreatorCodeById.get(session.createdBy) ?? null,
          openAt: session.openAt.toISOString(),
          closeAt: session.closeAt.toISOString(),
          isCompleted: completedSessions.some(
            (completedSession) => completedSession.id === session.id,
          ),
          ...counts,
          totalRecords:
            counts.presentCount +
            counts.lateCount +
            counts.absentCount +
            counts.excusedCount,
        };
      }),
      students: section.enrollments.map(({ user, enrolledAt }) => {
        const counts = studentCounts.get(user.id) ?? countsForStatuses();
        const totalRecords =
          counts.presentCount +
          counts.lateCount +
          counts.absentCount +
          counts.excusedCount;
        const attendedCount =
          counts.presentCount + counts.lateCount + counts.excusedCount;
        return {
          id: user.id,
          code: user.code,
          fullname: user.fullname,
          email: user.email,
          cohort: user.cohort,
          enrolledAt: enrolledAt.toISOString(),
          ...counts,
          totalRecords,
          attendanceRate: totalRecords
            ? Math.round((attendedCount / totalRecords) * 100)
            : 0,
          absenceRate: totalRecords
            ? Math.round((counts.absentCount / totalRecords) * 100)
            : 0,
          absentSessions: absentSessionsByStudent.get(user.id) ?? [],
        };
      }),
    };
  }

  async getSectionAttendanceMatrix(sectionId: number) {
    const section = await this.prisma.courseSection.findUnique({
      where: { id: sectionId },
      select: {
        id: true,
        code: true,
        course: { select: { code: true, name: true } },
        term: {
          select: {
            name: true,
            academicYear: true,
            semester: true,
          },
        },
        enrollments: {
          orderBy: { user: { code: 'asc' } },
          select: {
            status: true,
            user: { select: { id: true, code: true, fullname: true } },
          },
        },
        attendanceSessions: {
          where: { status: { not: 'cancelled' } },
          orderBy: { openAt: 'asc' },
          select: {
            id: true,
            title: true,
            openAt: true,
            closeAt: true,
            status: true,
          },
        },
      },
    });
    if (!section) {
      throw new NotFoundException('Không tìm thấy lớp học phần.');
    }

    const now = new Date();
    const sessions = section.attendanceSessions.filter(
      (session) => session.status === 'closed' || session.closeAt <= now,
    );
    const studentIds = section.enrollments.map(({ user }) => user.id);
    const sessionIds = sessions.map(({ id }) => id);
    const records =
      studentIds.length > 0 && sessionIds.length > 0
        ? await this.prisma.attendanceRecord.findMany({
            where: {
              userId: { in: studentIds },
              sessionId: { in: sessionIds },
            },
            select: {
              userId: true,
              sessionId: true,
              status: true,
              checkedInAt: true,
            },
          })
        : [];
    const recordsByUserAndSession = new Map(
      records.map((record) => [
        `${record.userId}:${record.sessionId}`,
        {
          status: record.status,
          checkedInAt: record.checkedInAt?.toISOString() ?? null,
        },
      ]),
    );

    return {
      section: {
        id: section.id,
        code: section.code,
        course: section.course,
        term: section.term,
      },
      sessions: sessions.map((session) => ({
        id: session.id,
        title: session.title,
        openAt: session.openAt.toISOString(),
        closeAt: session.closeAt.toISOString(),
      })),
      students: section.enrollments.map(({ user, status }) => ({
        userId: user.id,
        code: user.code,
        fullname: user.fullname,
        enrollmentStatus: status,
        records: sessions.map((session) => ({
          sessionId: session.id,
          ...(recordsByUserAndSession.get(`${user.id}:${session.id}`) ?? {
            status: null,
            checkedInAt: null,
          }),
        })),
      })),
    };
  }

  async setSectionDeviceTrustDelegation(
    sectionId: number,
    allowOrganizerDeviceTrust: boolean,
    actorUserId: number,
  ) {
    const section = await this.prisma.courseSection.findUnique({
      where: { id: sectionId },
      select: { id: true, code: true, allowOrganizerDeviceTrust: true },
    });
    if (!section) {
      throw new NotFoundException('Không tìm thấy lớp học phần.');
    }

    return this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.courseSection.update({
        where: { id: sectionId },
        data: { allowOrganizerDeviceTrust },
        select: { id: true, code: true, allowOrganizerDeviceTrust: true },
      });
      await transaction.auditLog.create({
        data: {
          actorUserId,
          action: 'DEVICE_TRUST_DELEGATION_UPDATED',
          entityType: 'CourseSection',
          entityId: String(sectionId),
          metadata: {
            sectionId,
            sectionCode: section.code,
            previousStatus: section.allowOrganizerDeviceTrust,
            nextStatus: allowOrganizerDeviceTrust,
          },
        },
      });
      return updated;
    });
  }

  async expandCourseSectionCapacity(sectionId: number, capacity?: number) {
    const section = await this.prisma.courseSection.findUnique({
      where: { id: sectionId },
      select: { id: true, capacity: true },
    });
    if (!section) {
      throw new NotFoundException('Không tìm thấy lớp học phần.');
    }
    if (capacity !== undefined) {
      const activeEnrollmentCount = await this.prisma.classEnrollment.count({
        where: { courseSectionId: sectionId, status: 'active' },
      });
      if (capacity < activeEnrollmentCount) {
        throw new BadRequestException({
          code: AttendanceSessionErrorCode.CAPACITY_BELOW_ENROLLMENT,
          message: `Sức chứa không thể thấp hơn ${activeEnrollmentCount} sinh viên đã ghi danh.`,
        });
      }
      return this.prisma.courseSection.update({
        where: { id: sectionId },
        data: { capacity },
        select: { id: true, capacity: true },
      });
    }
    if (
      section.capacity === null ||
      section.capacity >= MAX_COURSE_SECTION_CAPACITY
    ) {
      return section;
    }
    return this.prisma.courseSection.update({
      where: { id: sectionId },
      data: { capacity: MAX_COURSE_SECTION_CAPACITY },
      select: { id: true, capacity: true },
    });
  }

  async updateCourseSectionRoom(
    sectionId: number,
    roomId: number | null,
    actorUserId: number,
  ) {
    const section = await this.prisma.courseSection.findUnique({
      where: { id: sectionId },
      select: { id: true, code: true, roomId: true },
    });
    if (!section) {
      throw new NotFoundException('Không tìm thấy lớp học phần.');
    }

    if (roomId !== null) {
      const room = await this.prisma.room.findUnique({
        where: { id: roomId },
        select: { id: true, status: true },
      });
      if (!room) {
        throw new NotFoundException('Không tìm thấy phòng học được chọn.');
      }
      if (room.status !== 'ACTIVE') {
        throw new BadRequestException(
          'Phòng học đã ngừng hoạt động, không thể gán cho lớp học phần.',
        );
      }
    }

    return this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.courseSection.update({
        where: { id: sectionId },
        data: { roomId },
        select: {
          id: true,
          code: true,
          roomId: true,
          room: {
            select: {
              id: true,
              code: true,
              name: true,
              floor: true,
              status: true,
            },
          },
        },
      });
      await transaction.auditLog.create({
        data: {
          actorUserId,
          action: 'COURSE_SECTION_ROOM_UPDATED',
          entityType: 'CourseSection',
          entityId: String(sectionId),
          metadata: {
            sectionCode: section.code,
            previousRoomId: section.roomId,
            nextRoomId: roomId,
          },
        },
      });
      return updated;
    });
  }

  async updateSectionStudent(
    sectionId: number,
    userId: number,
    actorUserId: number,
    data: {
      fullname: string;
      dateOfBirth?: string | null;
      gender?: string | null;
      cohort?: string | null;
      email?: string | null;
    },
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const enrollment = await transaction.classEnrollment.findUnique({
        where: {
          courseSectionId_userId: { courseSectionId: sectionId, userId },
        },
        select: { status: true, user: { select: { id: true, role: true } } },
      });
      if (!enrollment || enrollment.status !== 'active' || enrollment.user.role !== 'participant') {
        throw new NotFoundException({
          code: AttendanceSessionErrorCode.ROSTER_STUDENT_NOT_FOUND,
          message: 'Không tìm thấy sinh viên đang ghi danh trong lớp học phần.',
        });
      }

      const updatedUser = await transaction.user.update({
        where: { id: userId },
        data: {
          fullname: data.fullname.trim(),
          ...(data.dateOfBirth !== undefined && {
            dateOfBirth: data.dateOfBirth,
          }),
          ...(data.gender !== undefined && { gender: data.gender }),
          ...(data.cohort !== undefined && { cohort: data.cohort }),
          ...(data.email !== undefined && { email: data.email?.trim() || null }),
        },
        select: {
          id: true,
          code: true,
          fullname: true,
          email: true,
          dateOfBirth: true,
          gender: true,
          cohort: true,
        },
      });
      await transaction.auditLog.create({
        data: {
          actorUserId,
          action: 'COURSE_SECTION_STUDENT_PROFILE_UPDATED',
          entityType: 'User',
          entityId: String(userId),
          metadata: {
            courseSectionId: sectionId,
            changedFields: Object.keys(data),
            profileScope: 'global',
          },
        },
      });

      return updatedUser;
    });
  }

  async removeSectionStudent(
    sectionId: number,
    userId: number,
    actorUserId: number,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const enrollment = await transaction.classEnrollment.findUnique({
        where: {
          courseSectionId_userId: { courseSectionId: sectionId, userId },
        },
        select: { status: true, user: { select: { code: true } } },
      });
      if (!enrollment || enrollment.status !== 'active') {
        throw new NotFoundException({
          code: AttendanceSessionErrorCode.ROSTER_STUDENT_NOT_FOUND,
          message: 'Không tìm thấy sinh viên đang ghi danh trong lớp học phần.',
        });
      }

      const updatedEnrollment = await transaction.classEnrollment.update({
        where: {
          courseSectionId_userId: { courseSectionId: sectionId, userId },
        },
        data: { status: 'withdrawn' },
        select: { courseSectionId: true, userId: true, status: true },
      });
      await transaction.auditLog.create({
        data: {
          actorUserId,
          action: 'COURSE_SECTION_STUDENT_WITHDRAWN',
          entityType: 'ClassEnrollment',
          entityId: `${sectionId}:${userId}`,
          metadata: {
            courseSectionId: sectionId,
            userId,
            studentCode: enrollment.user.code,
            previousStatus: enrollment.status,
            nextStatus: updatedEnrollment.status,
          },
        },
      });
      return updatedEnrollment;
    });
  }

  async importSectionRoster(
    sectionId: number,
    rawStudents: Array<string | ImportSectionStudentDto>,
  ) {
    const section = await this.prisma.courseSection.findUnique({
      where: { id: sectionId },
      select: { id: true, lecturerId: true },
    });
    if (!section) {
      throw new NotFoundException('Không tìm thấy lớp học phần.');
    }

    const errors: Array<{ row: number; code: string; reason: string }> = [];
    const duplicateCodes: string[] = [];
    const addError = (row: number, code: string, reason: string) => {
      errors.push({ row, code, reason });
    };
    const rowsByCode = new Map<string, ImportSectionStudentDto>();
    const participantRows: ImportSectionStudentDto[] = [];
    const lecturerRows: ImportSectionStudentDto[] = [];

    rawStudents.forEach((rawStudent, index) => {
      const student =
        typeof rawStudent === 'string'
          ? { studentCode: rawStudent }
          : rawStudent;
      const row = student.row ?? index + 2;
      const code = student.studentCode.trim().toUpperCase();
      const hasOtherData = Boolean(
        student.fullname ||
        student.middleName ||
        student.firstName ||
        student.email ||
        student.dateOfBirth ||
        student.gender ||
        student.cohort ||
        student.role,
      );
      if (!code) {
        if (hasOtherData) {
          addError(
            row,
            AttendanceSessionErrorCode.ROSTER_INVALID_CODE,
            'Thiếu mã sinh viên hoặc giảng viên.',
          );
        }
        return;
      }

      const legacyStudentCode = typeof rawStudent === 'string';
      const inferredRole = legacyStudentCode
        ? 'participant'
        : inferRosterRole(code);
      if (!inferredRole) {
        addError(
          row,
          AttendanceSessionErrorCode.ROSTER_INVALID_CODE,
          'Mã phải bắt đầu bằng chữ số (sinh viên) hoặc chữ cái (giảng viên).',
        );
        return;
      }
      if (rowsByCode.has(code)) {
        duplicateCodes.push(code);
        addError(
          row,
          AttendanceSessionErrorCode.ROSTER_DUPLICATE_CODE,
          `Mã ${code} đã xuất hiện ở dòng ${rowsByCode.get(code)?.row ?? 'trước đó'}.`,
        );
        return;
      }
      const declaredRole = student.role?.trim()
        ? normalizeRosterRole(student.role)
        : undefined;
      if (student.role?.trim() && !declaredRole) {
        addError(
          row,
          AttendanceSessionErrorCode.ROSTER_INVALID_ROLE,
          'Vai trò phải là Sinh viên/SV/Student hoặc Giảng viên/GV/Lecturer.',
        );
        return;
      }
      if (declaredRole && declaredRole !== inferredRole) {
        addError(
          row,
          AttendanceSessionErrorCode.ROSTER_ROLE_MISMATCH,
          'Vai trò không khớp với ký tự đầu của mã.',
        );
        return;
      }
      const email = student.email?.trim();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        addError(
          row,
          AttendanceSessionErrorCode.ROSTER_INVALID_EMAIL,
          'Email không hợp lệ.',
        );
        return;
      }
      const dateOfBirth = student.dateOfBirth?.trim();
      if (dateOfBirth && !isValidRosterDate(dateOfBirth)) {
        addError(
          row,
          AttendanceSessionErrorCode.ROSTER_INVALID_DATE,
          'Ngày sinh không hợp lệ; dùng định dạng YYYY-MM-DD.',
        );
        return;
      }

      const normalizedStudent = {
        ...student,
        studentCode: code,
        role: inferredRole,
        row,
      };
      rowsByCode.set(code, normalizedStudent);
      (inferredRole === 'participant' ? participantRows : lecturerRows).push(
        normalizedStudent,
      );
    });

    const participantResult =
      participantRows.length > 0
        ? await this.importParticipantSectionRoster(
            sectionId,
            participantRows.map(
              ({ role: _role, row: _row, ...student }) => student,
            ),
          )
        : {
            importedCodes: [],
            alreadyEnrolledCodes: [],
            unknownCodes: [],
            duplicateCodes: [],
            capacityExceededCodes: [],
            createdAccountCodes: [],
            oneTimeCredentials: [],
            usernameConflictCodes: [],
            missingAccountDataCodes: [],
            conflictingCodes: [],
            updatedAccountCodes: [],
          };

    const rowByCode = new Map(
      [...rowsByCode.values()].map((student) => [student.studentCode, student]),
    );
    const reportCodes = (
      codes: string[],
      errorCode: string,
      reason: (code: string) => string,
    ) => {
      for (const code of codes) {
        addError(rowByCode.get(code)?.row ?? 0, errorCode, reason(code));
      }
    };
    reportCodes(
      participantResult.unknownCodes,
      AttendanceSessionErrorCode.ROSTER_MISSING_NAME,
      (code) => `Không tìm thấy tài khoản ${code}; cần có họ tên để tạo mới.`,
    );
    reportCodes(
      participantResult.usernameConflictCodes,
      AttendanceSessionErrorCode.ROSTER_USERNAME_CONFLICT,
      (code) => `Tên đăng nhập của ${code} đã được sử dụng.`,
    );
    reportCodes(
      participantResult.capacityExceededCodes,
      AttendanceSessionErrorCode.ROSTER_CAPACITY_EXCEEDED,
      (code) => `Lớp đã hết sức chứa; chưa ghi danh ${code}.`,
    );
    reportCodes(
      participantResult.conflictingCodes,
      AttendanceSessionErrorCode.ROSTER_ROLE_CONFLICT,
      (code) => `Mã ${code} đang thuộc tài khoản có vai trò không phù hợp.`,
    );

    let lecturersAssigned = 0;
    const lecturerCreatedCodes: string[] = [];
    let lecturerOneTimeCredentials: Array<{
      studentCode: string;
      username: string;
      temporaryPassword: string;
    }> = [];
    let lecturerUpdatedAccounts = 0;

    for (const lecturer of lecturerRows) {
      const code = lecturer.studentCode;
      const fullname =
        lecturer.fullname?.trim() ||
        [lecturer.middleName?.trim(), lecturer.firstName?.trim()]
          .filter(Boolean)
          .join(' ');
      const existingUser = await this.prisma.user.findUnique({
        where: { code },
        select: {
          id: true,
          role: true,
          email: true,
          account: { select: { username: true } },
        },
      });
      if (!existingUser && !fullname) {
        addError(
          lecturer.row ?? 0,
          AttendanceSessionErrorCode.ROSTER_MISSING_NAME,
          `Cần có họ tên để tạo tài khoản giảng viên ${code}.`,
        );
      } else {
        const username = lecturer.username?.trim() || code;
        const usernameOwner = existingUser?.account
          ? null
          : await this.prisma.account.findUnique({
              where: { username },
              select: { userId: true },
            });
        if (usernameOwner && usernameOwner.userId !== existingUser?.id) {
          addError(
            lecturer.row ?? 0,
            AttendanceSessionErrorCode.ROSTER_USERNAME_CONFLICT,
            `Tên đăng nhập ${username} đã được sử dụng.`,
          );
        } else {
          const needsAccount = !existingUser?.account;
          const temporaryPassword = needsAccount
            ? randomBytes(24).toString('base64url')
            : undefined;
          const passwordHash = temporaryPassword
            ? await bcrypt.hash(temporaryPassword, 10)
            : undefined;
          const email = lecturer.email?.trim() || existingUser?.email || null;
          await this.prisma.$transaction(async (transaction) => {
            const user = existingUser
              ? await transaction.user.update({
                  where: { id: existingUser.id },
                  data: {
                    role: 'organizer',
                    ...(fullname ? { fullname } : {}),
                    email,
                    ...(lecturer.dateOfBirth
                      ? { dateOfBirth: lecturer.dateOfBirth }
                      : {}),
                    ...(lecturer.gender
                      ? { gender: lecturer.gender.trim() }
                      : {}),
                    ...(lecturer.studyMode?.trim()
                      ? { studyMode: lecturer.studyMode.trim() }
                      : {}),
                    homeroomClass: lecturer.cohort?.trim() || null,
                  },
                  select: { id: true },
                })
              : await transaction.user.create({
                  data: {
                    code,
                    role: 'organizer',
                    fullname,
                    email,
                    ...(lecturer.dateOfBirth
                      ? { dateOfBirth: lecturer.dateOfBirth }
                      : {}),
                    ...(lecturer.gender
                      ? { gender: lecturer.gender.trim() }
                      : {}),
                    ...(lecturer.studyMode?.trim()
                      ? { studyMode: lecturer.studyMode.trim() }
                      : {}),
                    homeroomClass: lecturer.cohort?.trim() || null,
                    account: {
                      create: {
                        username,
                        passwordHash: passwordHash!,
                        mustChangePassword: true,
                      },
                    },
                  },
                  select: { id: true },
                });
            if (existingUser && !existingUser.account) {
              await transaction.account.create({
                data: {
                  userId: user.id,
                  username,
                  passwordHash: passwordHash!,
                  mustChangePassword: true,
                },
              });
            }
            await transaction.courseSectionLecturer.upsert({
              where: {
                courseSectionId_userId: {
                  courseSectionId: sectionId,
                  userId: user.id,
                },
              },
              update: {},
              create: { courseSectionId: sectionId, userId: user.id },
            });
            if (section.lecturerId === null) {
              await transaction.courseSection.update({
                where: { id: sectionId },
                data: { lecturerId: user.id },
              });
              section.lecturerId = user.id;
            }
          });
          lecturersAssigned += 1;
          if (needsAccount) lecturerCreatedCodes.push(code);
          if (temporaryPassword && needsAccount) {
            lecturerOneTimeCredentials.push({
              studentCode: code,
              username,
              temporaryPassword,
            });
          }
          lecturerUpdatedAccounts =
            lecturerUpdatedAccounts + (existingUser?.account ? 1 : 0);
        }
      }
    }

    const oneTimeCredentials = [
      ...participantResult.oneTimeCredentials,
      ...lecturerOneTimeCredentials,
    ];
    const createdAccountCodes = [
      ...participantResult.createdAccountCodes,
      ...lecturerCreatedCodes,
    ];
    const {
      updatedAccountCodes: updatedStudentAccountCodes,
      ...participantResponse
    } = participantResult;

    return {
      ...participantResponse,
      duplicateCodes,
      createdAccountCodes,
      oneTimeCredentials,
      totalRows: rawStudents.length,
      studentsEnrolled: participantResult.importedCodes.length,
      lecturersAssigned,
      createdAccounts: createdAccountCodes.length,
      updatedAccounts:
        updatedStudentAccountCodes.length + lecturerUpdatedAccounts,
      errors: errors.sort((left, right) => left.row - right.row),
    };
  }

  /**
   * Tìm hoặc tạo cây `Unit` theo mã lớp (`cohort`):
   * - Cấp 0: Khoa/Đơn vị cha (suy từ tiền tố lớp, VD: `CTK*` → `Khoa Công nghệ Thông tin`)
   * - Cấp 1: Lớp hành chính (`parentId` trỏ về Khoa cha)
   */
  private async resolveClassUnitIds(
    transaction: Prisma.TransactionClient,
    rawCohorts: readonly (string | null | undefined)[],
  ): Promise<Map<string, number>> {
    const cohortsByKey = new Map<string, string>();
    for (const raw of rawCohorts) {
      const trimmed = raw?.trim();
      if (!trimmed) continue;
      const key = trimmed.toUpperCase();
      if (!cohortsByKey.has(key)) cohortsByKey.set(key, trimmed);
    }

    const result = new Map<string, number>();
    if (cohortsByKey.size === 0) return result;

    // Tạo/tìm các Khoa cha trước để lớp được gắn đúng `parentId` và `level = 1`.
    const facultyUnitIds = new Map<string, number>();
    for (const name of cohortsByKey.values()) {
      const faculty = resolveFacultyFromCohort(name);
      if (!faculty.code || facultyUnitIds.has(faculty.code)) continue;
      const facultyUnit = await transaction.unit.upsert({
        where: { externalCode: faculty.code },
        update: {},
        create: {
          name: faculty.name,
          externalCode: faculty.code,
          level: 0,
          parentId: null,
        },
        select: { id: true },
      });
      facultyUnitIds.set(faculty.code, facultyUnit.id);
    }

    const keys = [...cohortsByKey.keys()];
    const existingUnits = await transaction.unit.findMany({
      where: {
        OR: [
          { externalCode: { in: keys } },
          { name: { in: [...cohortsByKey.values()], mode: 'insensitive' } },
        ],
      },
      select: { id: true, name: true, externalCode: true, parentId: true, level: true },
    });

    const existingByKey = new Map<string, (typeof existingUnits)[number]>();
    for (const unit of existingUnits) {
      const codeKey = unit.externalCode?.trim().toUpperCase();
      if (codeKey && cohortsByKey.has(codeKey) && !existingByKey.has(codeKey)) {
        existingByKey.set(codeKey, unit);
      }
      const nameKey = unit.name.trim().toUpperCase();
      if (cohortsByKey.has(nameKey) && !existingByKey.has(nameKey)) {
        existingByKey.set(nameKey, unit);
      }
    }

    for (const [key, name] of cohortsByKey.entries()) {
      const faculty = resolveFacultyFromCohort(name);
      const parentId = faculty.code
        ? (facultyUnitIds.get(faculty.code) ?? null)
        : null;
      const targetLevel = parentId !== null ? 1 : 0;
      const existingUnit = existingByKey.get(key);

      if (existingUnit) {
        if (
          parentId !== null &&
          existingUnit.id !== parentId &&
          existingUnit.parentId === null &&
          existingUnit.level === 0
        ) {
          await transaction.unit.update({
            where: { id: existingUnit.id },
            data: { parentId, level: targetLevel },
          });
        }
        result.set(key, existingUnit.id);
        continue;
      }

      const unit = await transaction.unit.upsert({
        where: { externalCode: key },
        update: {},
        create: {
          name,
          externalCode: key,
          level: targetLevel,
          parentId,
        },
        select: { id: true },
      });
      result.set(key, unit.id);
    }

    return result;
  }

  private async importParticipantSectionRoster(
    sectionId: number,
    rawStudents: Array<string | ImportSectionStudentDto>,
  ) {
    const section = await this.prisma.courseSection.findUnique({
      where: { id: sectionId },
      select: { id: true, capacity: true },
    });
    if (!section) {
      throw new NotFoundException('Không tìm thấy lớp học phần.');
    }

    const seen = new Set<string>();
    const requestedStudents: ImportSectionStudentDto[] = [];
    const duplicateCodes: string[] = [];
    for (const rawStudent of rawStudents) {
      const student =
        typeof rawStudent === 'string'
          ? { studentCode: rawStudent }
          : rawStudent;
      const code = student.studentCode.trim().toUpperCase();
      if (!code) continue;
      if (seen.has(code)) {
        duplicateCodes.push(code);
      } else {
        seen.add(code);
        requestedStudents.push({ ...student, studentCode: code });
      }
    }
    if (duplicateCodes.length > 0) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.DUPLICATE_STUDENT_CODE,
        message: `MSSV bị trùng trong danh sách: ${[...new Set(duplicateCodes)].join(', ')}`,
      });
    }
    if (requestedStudents.length === 0) {
      throw new BadRequestException('File không có mã sinh viên hợp lệ.');
    }

    const users = await this.prisma.user.findMany({
      where: {
        code: {
          in: requestedStudents.map(({ studentCode }) => studentCode),
          mode: 'insensitive',
        },
      },
      select: {
        id: true,
        code: true,
        role: true,
        fullname: true,
        dateOfBirth: true,
        gender: true,
        cohort: true,
        account: { select: { username: true } },
      },
    });
    const usersByCode = new Map(
      users.map((user) => [user.code.toUpperCase(), user]),
    );
    const requestedUsernames = requestedStudents
      .filter(({ studentCode }) => {
        const user = usersByCode.get(studentCode);
        return !user || !user.account;
      })
      .map(({ username, studentCode }) => username?.trim() || studentCode);
    const accounts =
      requestedUsernames.length > 0
        ? await this.prisma.account.findMany({
            where: { username: { in: requestedUsernames } },
            select: { username: true, userId: true },
          })
        : [];
    const accountsByUsername = new Map(
      accounts.map((account) => [account.username, account]),
    );
    const usernameCodes = new Map<string, string>();
    const usernameConflictCodes: string[] = [];
    const missingAccountDataCodes: string[] = [];
    const unknownCodes: string[] = [];
    const conflictingCodes: string[] = [];
    const importableRows: Array<{
      student: ImportSectionStudentDto;
      existingUser: (typeof users)[number] | null;
      fullname: string;
    }> = [];

    for (const student of requestedStudents) {
      const existingUser = usersByCode.get(student.studentCode);
      if (existingUser && existingUser.role !== 'participant') {
        conflictingCodes.push(student.studentCode);
        continue;
      }
      const fullname =
        student.fullname?.trim() ||
        [student.middleName?.trim(), student.firstName?.trim()]
          .filter(Boolean)
          .join(' ');
      if (!existingUser && !fullname) {
        missingAccountDataCodes.push(student.studentCode);
        unknownCodes.push(student.studentCode);
        continue;
      }
      if (!existingUser || !existingUser.account) {
        const username = student.username?.trim() || student.studentCode;
        const previousCode = usernameCodes.get(username);
        const account = accountsByUsername.get(username);
        if (previousCode || account) {
          usernameConflictCodes.push(student.studentCode);
          continue;
        }
        usernameCodes.set(username, student.studentCode);
      }
      importableRows.push({
        student,
        existingUser: existingUser ?? null,
        fullname,
      });
    }

    const temporaryPasswords = new Map<string, string>();
    const passwordHashes = new Map<string, string>();
    const rowsNeedingPasswordHash = importableRows.filter(
      ({ existingUser }) => !existingUser?.account,
    );
    for (let index = 0; index < rowsNeedingPasswordHash.length; index += 50) {
      await Promise.all(
        rowsNeedingPasswordHash
          .slice(index, index + 50)
          .map(async ({ student }) => {
            const temporaryPassword = randomBytes(24).toString('base64url');
            temporaryPasswords.set(student.studentCode, temporaryPassword);
            passwordHashes.set(
              student.studentCode,
              await bcrypt.hash(temporaryPassword, 10),
            );
          }),
      );
    }

    return this.prisma.$transaction(
      async (transaction) => {
        const importableUserIds = importableRows.flatMap(({ existingUser }) =>
          existingUser ? [existingUser.id] : [],
        );
        const existing = await transaction.classEnrollment.findMany({
          where: {
            courseSectionId: sectionId,
            userId: { in: importableUserIds },
          },
          select: { userId: true, status: true },
        });
        const activeUserIds = new Set(
          existing
            .filter((enrollment) => enrollment.status === 'active')
            .map((enrollment) => enrollment.userId),
        );
        const activeEnrollmentCount = await transaction.classEnrollment.count({
          where: { courseSectionId: sectionId, status: 'active' },
        });
        const unitIdsByCohort = await this.resolveClassUnitIds(
          transaction,
          importableRows.map(({ student }) => student.cohort),
        );
        const resolveUnitId = (cohort?: string | null): number | undefined => {
          const key = cohort?.trim().toUpperCase();
          return key ? unitIdsByCohort.get(key) : undefined;
        };

        await Promise.all(
          importableRows.map(({ student, existingUser, fullname }) => {
            if (!existingUser) return null;
            const cohort = student.cohort?.trim();
            const academicYear = student.academicYear?.trim();
            const studyMode = student.studyMode?.trim();
            const unitId = resolveUnitId(cohort);
            return transaction.user.update({
              where: { id: existingUser.id },
              data: {
                ...(fullname ? { fullname } : {}),
                email:
                  student.email?.trim() || `${student.studentCode}@dlu.edu.vn`,
                ...(student.dateOfBirth
                  ? { dateOfBirth: student.dateOfBirth }
                  : {}),
                ...(student.gender ? { gender: student.gender.trim() } : {}),
                ...(cohort ? { cohort } : {}),
                ...(academicYear ? { academicYear } : {}),
                ...(studyMode ? { studyMode } : {}),
                ...(unitId !== undefined ? { unitId } : {}),
              },
            });
          }),
        );
        const alreadyEnrolledRows = importableRows.filter(
          ({ existingUser }) =>
            existingUser && activeUserIds.has(existingUser.id),
        );
        const candidates = importableRows.filter(
          ({ existingUser }) =>
            !existingUser || !activeUserIds.has(existingUser.id),
        );
        const availableSlots = Math.max(
          0,
          Math.min(
            section.capacity ?? MAX_COURSE_SECTION_CAPACITY,
            MAX_COURSE_SECTION_CAPACITY,
          ) - activeEnrollmentCount,
        );
        const acceptedRows = candidates.slice(0, availableSlots);
        const capacityExceededCodes = candidates
          .slice(availableSlots)
          .map(({ student }) => student.studentCode);

        const existingUsersNeedingAccounts = [
          ...alreadyEnrolledRows,
          ...acceptedRows,
        ].filter((row) => row.existingUser && !row.existingUser.account);
        await Promise.all(
          existingUsersNeedingAccounts.map(
            async ({ student, existingUser }) => {
              const passwordHash = passwordHashes.get(student.studentCode);
              if (!passwordHash || !existingUser) {
                throw new BadRequestException(
                  `Không tạo được thông tin xác thực cho sinh viên ${student.studentCode}.`,
                );
              }
              await transaction.account.create({
                data: {
                  userId: existingUser.id,
                  username: student.username?.trim() || student.studentCode,
                  passwordHash,
                  mustChangePassword: true,
                },
              });
            },
          ),
        );

        const acceptedUsers = await Promise.all(
          acceptedRows.map(async (row) => {
            const { student, existingUser, fullname } = row;
            const cohort = student.cohort?.trim();
            const academicYear = student.academicYear?.trim();
            const studyMode = student.studyMode?.trim();
            const unitId = resolveUnitId(cohort);
            const profile = {
              fullname:
                fullname || existingUser?.fullname || student.studentCode,
              email:
                student.email?.trim() || `${student.studentCode}@dlu.edu.vn`,
              ...(student.dateOfBirth
                ? { dateOfBirth: student.dateOfBirth }
                : {}),
              ...(student.gender ? { gender: student.gender.trim() } : {}),
              ...(cohort ? { cohort } : {}),
              ...(academicYear ? { academicYear } : {}),
              ...(studyMode ? { studyMode } : {}),
              ...(unitId !== undefined ? { unitId } : {}),
            };
            if (existingUser) {
              return { id: existingUser.id, code: existingUser.code };
            }

            const passwordHash = passwordHashes.get(student.studentCode);
            if (!passwordHash) {
              throw new BadRequestException(
                `Không tạo được thông tin xác thực cho sinh viên ${student.studentCode}.`,
              );
            }
            return transaction.user.create({
              data: {
                code: student.studentCode,
                role: 'participant',
                ...profile,
                account: {
                  create: {
                    username: student.username?.trim() || student.studentCode,
                    passwordHash,
                    mustChangePassword: true,
                  },
                },
              },
              select: { id: true, code: true },
            });
          }),
        );

        await Promise.all(
          acceptedUsers.map((user) =>
            transaction.classEnrollment.upsert({
              where: {
                courseSectionId_userId: {
                  courseSectionId: sectionId,
                  userId: user.id,
                },
              },
              update: { status: 'active' },
              create: {
                courseSectionId: sectionId,
                userId: user.id,
                status: 'active',
              },
            }),
          ),
        );

        const oneTimeCredentialRows = [
          ...existingUsersNeedingAccounts,
          ...acceptedRows.filter(({ existingUser }) => !existingUser),
        ];
        const oneTimeCredentials = oneTimeCredentialRows.map(({ student }) => {
          const temporaryPassword = temporaryPasswords.get(student.studentCode);
          if (!temporaryPassword) {
            throw new BadRequestException(
              `Không tạo được thông tin kích hoạt cho sinh viên ${student.studentCode}.`,
            );
          }
          return {
            studentCode: student.studentCode,
            username: student.username?.trim() || student.studentCode,
            temporaryPassword,
          };
        });

        return {
          importedCodes: acceptedUsers.map((user) => user.code),
          alreadyEnrolledCodes: alreadyEnrolledRows.map(
            ({ student }) => student.studentCode,
          ),
          unknownCodes,
          duplicateCodes,
          capacityExceededCodes,
          createdAccountCodes: oneTimeCredentials.map(
            ({ studentCode }) => studentCode,
          ),
          oneTimeCredentials,
          usernameConflictCodes,
          missingAccountDataCodes,
          conflictingCodes,
          updatedAccountCodes: importableRows.flatMap(
            ({ student, existingUser }) =>
              existingUser?.account ? [student.studentCode] : [],
          ),
        };
      },
      { timeout: 30_000 },
    );
  }

  async createTimetableSlot(
    sectionId: number,
    input: {
      dayOfWeek?: number;
      scheduledDate?: string;
      startMinute: number;
      endMinute: number;
      roomId?: number;
    },
  ) {
    const scheduledDate = input.scheduledDate
      ? new Date(`${input.scheduledDate}T00:00:00.000Z`)
      : null;
    const dayOfWeek = scheduledDate
      ? scheduledDate.getUTCDay() || 7
      : input.dayOfWeek;
    if (dayOfWeek === undefined) {
      throw new BadRequestException('Vui lòng chọn Thứ hoặc ngày học cụ thể.');
    }
    const normalizedInput = { ...input, dayOfWeek, scheduledDate };
    await this.assertTimetableSlotInput(sectionId, normalizedInput);
    return this.prisma.timetableSlot.create({
      data: {
        courseSectionId: sectionId,
        dayOfWeek,
        startMinute: input.startMinute,
        endMinute: input.endMinute,
        ...(input.roomId !== undefined ? { roomId: input.roomId } : {}),
        scheduledDate,
      },
      include: { room: { select: { id: true, code: true, name: true } } },
    });
  }

  async updateTimetableSlot(
    sectionId: number,
    slotId: number,
    input: {
      dayOfWeek?: number;
      scheduledDate?: string | null;
      startMinute?: number;
      endMinute?: number;
      roomId?: number | null;
    },
  ) {
    const existing = await this.prisma.timetableSlot.findFirst({
      where: { id: slotId, courseSectionId: sectionId },
    });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy ca học trong lớp học phần.');
    }

    const scheduledDate =
      input.scheduledDate === undefined
        ? existing.scheduledDate
        : input.scheduledDate === null
          ? null
          : new Date(`${input.scheduledDate}T00:00:00.000Z`);
    const dayOfWeek = input.scheduledDate
      ? scheduledDate!.getUTCDay() || 7
      : (input.dayOfWeek ?? existing.dayOfWeek);
    const updatedInput = {
      dayOfWeek,
      scheduledDate,
      startMinute: input.startMinute ?? existing.startMinute,
      endMinute: input.endMinute ?? existing.endMinute,
      roomId:
        input.roomId === undefined
          ? (existing.roomId ?? undefined)
          : (input.roomId ?? undefined),
    };
    await this.assertTimetableSlotInput(sectionId, updatedInput, slotId);
    return this.prisma.timetableSlot.update({
      where: { id: slotId },
      data: {
        dayOfWeek,
        scheduledDate,
        ...(input.startMinute !== undefined
          ? { startMinute: input.startMinute }
          : {}),
        ...(input.endMinute !== undefined
          ? { endMinute: input.endMinute }
          : {}),
        ...(input.roomId !== undefined ? { roomId: input.roomId } : {}),
      },
      include: { room: { select: { id: true, code: true, name: true } } },
    });
  }

  async deleteTimetableSlot(sectionId: number, slotId: number): Promise<void> {
    const slot = await this.prisma.timetableSlot.findFirst({
      where: { id: slotId, courseSectionId: sectionId },
      include: { _count: { select: { attendanceSessions: true } } },
    });
    if (!slot) {
      throw new NotFoundException('Không tìm thấy ca học trong lớp học phần.');
    }
    if (slot._count.attendanceSessions > 0) {
      throw new ConflictException(
        'Không thể xóa ca học đã được dùng cho phiên điểm danh.',
      );
    }
    await this.prisma.timetableSlot.delete({ where: { id: slotId } });
  }

  private async assertTimetableSlotInput(
    sectionId: number,
    input: {
      dayOfWeek: number;
      scheduledDate?: Date | null;
      startMinute: number;
      endMinute: number;
      roomId?: number;
    },
    excludeSlotId?: number,
  ): Promise<void> {
    const section = await this.prisma.courseSection.findUnique({
      where: { id: sectionId },
      select: {
        id: true,
        roomId: true,
        term: { select: { startDate: true, endDate: true } },
      },
    });
    if (!section) {
      throw new NotFoundException('Không tìm thấy lớp học phần.');
    }
    if (input.endMinute <= input.startMinute) {
      throw new BadRequestException('Giờ kết thúc phải sau giờ bắt đầu.');
    }
    if (
      !Number.isInteger(input.dayOfWeek) ||
      input.dayOfWeek < 1 ||
      input.dayOfWeek > 7
    ) {
      throw new BadRequestException('Vui lòng chọn một Thứ hợp lệ.');
    }
    if (input.scheduledDate) {
      const dateKey = input.scheduledDate.toISOString().slice(0, 10);
      const termStart = section.term.startDate.toISOString().slice(0, 10);
      const termEnd = section.term.endDate.toISOString().slice(0, 10);
      if (dateKey < termStart || dateKey > termEnd) {
        throw new BadRequestException(
          'Ngày học cụ thể phải nằm trong khoảng ngày của học kỳ.',
        );
      }
    }

    const effectiveRoomId = input.roomId ?? section.roomId ?? undefined;
    if (effectiveRoomId !== undefined) {
      const room = await this.prisma.room.findUnique({
        where: { id: effectiveRoomId },
        select: { status: true },
      });
      if (!room || room.status !== 'ACTIVE') {
        throw new BadRequestException(
          'Phòng học được chọn không hợp lệ hoặc đã ngừng sử dụng.',
        );
      }
    }

    const overlappingSlots = await this.prisma.timetableSlot.findMany({
      where: {
        dayOfWeek: input.dayOfWeek,
        startMinute: { lt: input.endMinute },
        endMinute: { gt: input.startMinute },
        ...(excludeSlotId !== undefined ? { id: { not: excludeSlotId } } : {}),
      },
      select: {
        id: true,
        courseSectionId: true,
        roomId: true,
        scheduledDate: true,
        courseSection: { select: { roomId: true } },
      },
    });
    const targetDateKey =
      input.scheduledDate?.toISOString().slice(0, 10) ?? null;
    const overlap = overlappingSlots.some(
      (slot) =>
        (targetDateKey === null ||
          slot.scheduledDate === null ||
          slot.scheduledDate.toISOString().slice(0, 10) === targetDateKey) &&
        (slot.courseSectionId === sectionId ||
          (effectiveRoomId !== undefined &&
            (slot.roomId ?? slot.courseSection.roomId) === effectiveRoomId)),
    );
    if (overlap) {
      throw new ConflictException(
        'Ca học bị trùng giờ với một ca khác trong cùng ngày hoặc phòng đã được dùng.',
      );
    }
  }

  async getDetail(
    sessionId: number,
    user?: { userId: number; role: string },
  ): Promise<AttendanceSessionDetailResponse> {
    const session = user
      ? await this.attendanceSessionsService.findByIdForUser(sessionId, user)
      : await this.attendanceSessionsService.findById(sessionId);

    const records =
      await this.attendanceRecordsService.findBySessionId(sessionId);

    const users = await this.usersService.findByIds(
      records.map((record) => record.userId),
    );
    const [creator, units] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: session.createdBy },
        select: { fullname: true },
      }),
      this.prisma.unit.findMany({
        where: {
          id: {
            in: users.flatMap((user) =>
              user.unitId === null ? [] : [user.unitId],
            ),
          },
        },
        select: { id: true, name: true },
      }),
    ]);
    const unitNames = new Map(units.map((unit) => [unit.id, unit.name]));

    const attempts = await this.prisma.attendanceAttempt.findMany({
      where: { sessionId },
      include: {
        user: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    const historyEvents = await this.prisma.attendanceHistoryEvent.findMany({
      where: { sessionId },
      include: { actor: { select: { fullname: true } } },
      orderBy: { createdAt: 'desc' },
    });
    const latestLecturerVerification =
      await this.prisma.lecturerLocationVerification.findFirst({
        where: { sessionId, status: 'PASS' },
        orderBy: { createdAt: 'desc' },
      });
    const registeredDevices: Prisma.RegisteredDeviceGetPayload<{
      select: {
        id: true;
        userId: true;
        deviceId: true;
        trustStatus: true;
      };
    }>[] = [];
    for (const batch of createRegisteredDeviceLookupBatches(attempts)) {
      registeredDevices.push(
        ...(await this.prisma.registeredDevice.findMany({
          where: {
            userId: { in: batch.userIds },
            deviceId: { in: batch.deviceIds },
            isActive: true,
          },
          select: { id: true, userId: true, deviceId: true, trustStatus: true },
        })),
      );
    }
    const deviceByUserAndId = new Map(
      registeredDevices.map((device) => [
        `${device.userId}:${device.deviceId}`,
        device,
      ]),
    );
    const geo = this.geoService ?? new GeoService();

    const mappedAttempts: AttendanceAttemptDto[] = attempts.map((attempt) => {
      const device = deviceByUserAndId.get(
        `${attempt.userId}:${attempt.deviceId}`,
      );
      let distanceToLecturer: number | null = null;
      let lecturerProximityVerdict: 'NEAR' | 'FAR' | 'NO_DATA' | null = null;

      if (latestLecturerVerification) {
        distanceToLecturer = Math.round(
          geo.getDistanceInMeters(
            Number(attempt.latitude),
            Number(attempt.longitude),
            Number(latestLecturerVerification.latitude),
            Number(latestLecturerVerification.longitude),
          ),
        );
        const nearThreshold = session.lecturerValidationRadius ?? 25;
        lecturerProximityVerdict =
          distanceToLecturer <= nearThreshold ? 'NEAR' : 'FAR';
      } else {
        lecturerProximityVerdict = 'NO_DATA';
      }

      return {
        registeredDeviceId: device?.id ?? null,
        deviceTrustStatus: device?.trustStatus ?? null,
        id: attempt.id,
        userId: attempt.userId,
        userCode: attempt.user.code,
        userFullname: attempt.user.fullname,
        latitude: Number(attempt.latitude),
        longitude: Number(attempt.longitude),
        accuracy: Number(attempt.accuracy),
        distanceToCenter: Number(attempt.distanceToCenter),
        distanceToLecturer,
        lecturerProximityVerdict,
        deviceId: attempt.deviceId,
        isMockLocation: attempt.isMockLocation,
        serverTimestamp: attempt.serverTimestamp.toISOString(),
        result: attempt.result,
        reasons: attempt.reasons,
        metadata: attempt.metadata as Record<string, unknown> | null,
        reviewedAt: attempt.reviewedAt?.toISOString() ?? null,
        reviewedBy: attempt.reviewedBy,
        reviewNote: attempt.reviewNote,
        reviewReason: attempt.reviewReason,
      };
    });

    const mappedHistoryEvents: AttendanceHistoryEventDto[] = historyEvents.map(
      (event) => ({
        id: event.id,
        sessionId: event.sessionId,
        userId: event.userId,
        attemptId: event.attemptId,
        sessionTitle: session.title,
        eventType: event.eventType,
        status: event.status,
        attemptResult: event.attemptResult,
        reasons: event.reasons,
        reviewReason: event.reviewReason,
        note: event.note,
        actorName: event.actor?.fullname ?? null,
        createdAt: event.createdAt.toISOString(),
      }),
    );

    return this.toDetail(
      session,
      records,
      users,
      mappedAttempts,
      mappedHistoryEvents,
      unitNames,
      creator?.fullname ?? null,
    );
  }

  async getLiveSnapshot(
    sessionId: number,
    user: { userId: number; role: string },
    ifNoneMatch?: string,
  ): Promise<{
    etag: string;
    notModified: boolean;
    snapshot?: AttendanceSessionLiveSnapshot;
  }> {
    const session = await this.attendanceSessionsService.findCachedByIdForUser(
      sessionId,
      user,
    );
    const version =
      await this.attendanceRecordsService.getBufferVersion(sessionId);
    const etag = `"v${version}"`;
    const matches = ifNoneMatch
      ?.split(',')
      .map((value) => value.trim())
      .some((value) => value === etag || value === '*');
    if (session.status === 'open' && matches) {
      return { etag, notModified: true };
    }

    const records =
      session.status === 'open'
        ? await this.attendanceRecordsService.findBufferedStatusesBySession(
            sessionId,
          )
        : [];

    return {
      etag,
      notModified: false,
      snapshot: { sessionStatus: session.status, records },
    };
  }

  async getLecturerAnalytics(
    lecturerId: number,
    isAdmin = false,
  ): Promise<LecturerAttendanceAnalytics> {
    const sessions = await this.prisma.attendanceSession.findMany({
      where: isAdmin ? {} : { createdBy: lecturerId },
      select: {
        id: true,
        title: true,
        openAt: true,
        closeAt: true,
        status: true,
        attendanceRecords: {
          select: {
            userId: true,
            status: true,
            user: { select: { code: true, fullname: true, cohort: true } },
          },
        },
        attempts: {
          where: { result: 'REVIEW' },
          select: {
            id: true,
            userId: true,
            reasons: true,
            serverTimestamp: true,
            user: { select: { code: true, fullname: true } },
          },
        },
      },
    });

    const records = sessions.flatMap((session) => session.attendanceRecords);
    const count = (status: string) =>
      records.filter((record) => record.status === status).length;
    const presentCount = count('present');
    const lateCount = count('late');
    const absentCount = count('absent');
    const excusedCount = count('excused');
    const totalRecords = records.length;
    const attendanceRate = totalRecords
      ? Math.round(
          ((presentCount + lateCount + excusedCount) / totalRecords) * 100,
        )
      : 0;

    const byStudent = new Map<
      number,
      {
        userCode: string;
        fullname: string;
        cohort: string | null;
        absentCount: number;
        closedAbsentCount: number;
        total: number;
        attended: number;
      }
    >();
    const now = new Date();
    for (const session of sessions) {
      const sessionIsClosed =
        session.status !== 'cancelled' &&
        (session.status === 'closed' || now > session.closeAt);
      for (const record of session.attendanceRecords) {
        const student = byStudent.get(record.userId) ?? {
          userCode: record.user.code,
          fullname: record.user.fullname,
          cohort: record.user.cohort ?? null,
          absentCount: 0,
          closedAbsentCount: 0,
          total: 0,
          attended: 0,
        };
        student.total += 1;
        if (record.status === 'absent') {
          student.absentCount += 1;
          if (sessionIsClosed) student.closedAbsentCount += 1;
        }
        if (
          record.status === 'present' ||
          record.status === 'late' ||
          record.status === 'excused'
        ) {
          student.attended += 1;
        }
        byStudent.set(record.userId, student);
      }
    }

    const atRiskStudents = [...byStudent.entries()]
      .map(([userId, student]) => ({
        userId,
        userCode: student.userCode,
        fullname: student.fullname,
        cohort: student.cohort,
        absentCount: student.absentCount,
        closedAbsentCount: student.closedAbsentCount,
        totalSessions: student.total,
        attendanceRate: Math.round((student.attended / student.total) * 100),
      }))
      .filter((student) => student.absentCount > 0)
      .sort(
        (left, right) =>
          right.absentCount - left.absentCount ||
          left.attendanceRate - right.attendanceRate,
      );
    const reviewItems = sessions
      .flatMap((session) =>
        session.attempts.map((attempt) => ({
          attemptId: attempt.id,
          sessionId: session.id,
          sessionTitle: session.title,
          sessionOpenAt: session.openAt.toISOString(),
          userId: attempt.userId,
          userCode: attempt.user.code,
          fullname: attempt.user.fullname,
          reasons: attempt.reasons,
          attemptedAt: attempt.serverTimestamp.toISOString(),
        })),
      )
      .sort(
        (left, right) =>
          Date.parse(right.attemptedAt) - Date.parse(left.attemptedAt),
      );

    return {
      totalSessions: sessions.length,
      totalStudents: byStudent.size,
      totalRecords,
      presentCount,
      lateCount,
      absentCount,
      excusedCount,
      attendanceRate,
      reviewCount: sessions.reduce(
        (sum, session) => sum + session.attempts.length,
        0,
      ),
      reviewItems,
      atRiskStudents,
    };
  }

  /**
   * Lấy ghi chú mới nhất theo cặp (sessionId, userId), ưu tiên ghi chú từ
   * lịch sử cập nhật/duyệt (`attendance_history_events`), sau đó đến `review_note`.
   */
  private async loadLatestNotesBySessionUser(
    pairs: ReadonlyArray<{ sessionId: number; userId: number }>,
  ): Promise<Map<string, string>> {
    const notes = new Map<string, string>();
    if (pairs.length === 0) return notes;

    const targetKeys = new Set(
      pairs.map((pair) => `${pair.sessionId}:${pair.userId}`),
    );
    const sessionIds = [...new Set(pairs.map((pair) => pair.sessionId))];
    const userIds = [...new Set(pairs.map((pair) => pair.userId))];

    const [historyNotes, attemptNotes] = await Promise.all([
      this.prisma.attendanceHistoryEvent.findMany({
        where: {
          sessionId: { in: sessionIds },
          userId: { in: userIds },
          note: { not: null },
        },
        orderBy: { createdAt: 'desc' },
        select: { sessionId: true, userId: true, note: true },
      }),
      this.prisma.attendanceAttempt.findMany({
        where: {
          sessionId: { in: sessionIds },
          userId: { in: userIds },
          reviewNote: { not: null },
        },
        orderBy: { createdAt: 'desc' },
        select: { sessionId: true, userId: true, reviewNote: true },
      }),
    ]);

    for (const row of historyNotes) {
      const key = `${row.sessionId}:${row.userId}`;
      const text = row.note?.trim();
      if (targetKeys.has(key) && text && !notes.has(key)) {
        notes.set(key, text);
      }
    }
    for (const row of attemptNotes) {
      const key = `${row.sessionId}:${row.userId}`;
      const text = row.reviewNote?.trim();
      if (targetKeys.has(key) && text && !notes.has(key)) {
        notes.set(key, text);
      }
    }

    return notes;
  }

  async getAbsenceStatistics(
    from?: string,
    to?: string,
  ): Promise<AttendanceAbsenceStatisticsResponse> {
    const fromDate = from ? new Date(from) : undefined;
    const toDate = to ? new Date(to) : undefined;
    if (
      (fromDate && Number.isNaN(fromDate.getTime())) ||
      (toDate && Number.isNaN(toDate.getTime())) ||
      (fromDate && toDate && fromDate > toDate)
    ) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_TIME_RANGE,
        message: 'Khoảng thời gian thống kê không hợp lệ.',
      });
    }

    const now = new Date();
    const openAt: Prisma.DateTimeFilter = {};
    if (fromDate) openAt.gte = fromDate;
    if (toDate) openAt.lte = toDate;
    const sessionFilter: Prisma.AttendanceSessionWhereInput = {
      status: { not: 'cancelled' },
      OR: [{ status: 'closed' }, { closeAt: { lte: now } }],
      ...(fromDate || toDate ? { openAt } : {}),
    };

    const records = await this.prisma.attendanceRecord.findMany({
      where: {
        status: 'absent',
        session: { is: sessionFilter },
      },
      select: {
        sessionId: true,
        userId: true,
        user: {
          select: { code: true, fullname: true, cohort: true },
        },
        session: {
          select: {
            id: true,
            title: true,
            openAt: true,
            timetableSlot: {
              select: { startMinute: true, endMinute: true },
            },
          },
        },
      },
    });
    const noteBySessionUser = await this.loadLatestNotesBySessionUser(
      records.map((record) => ({
        sessionId: record.sessionId,
        userId: record.userId,
      })),
    );
    const formatPeriod = (startMinute: number, endMinute: number) => {
      const formatTime = (minute: number) =>
        `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(
          minute % 60,
        ).padStart(2, '0')}`;
      return `${formatTime(startMinute)}–${formatTime(endMinute)}`;
    };

    type EventGroup = AttendanceAbsenceStatisticsResponse['byEvent'][number];
    type ClassGroup =
      AttendanceAbsenceStatisticsResponse['faculties'][number]['classes'][number];
    type FacultyGroup =
      AttendanceAbsenceStatisticsResponse['faculties'][number];
    const eventsById = new Map<number, EventGroup>();
    const periodsByKey = new Map<
      string,
      AttendanceAbsenceStatisticsResponse['byPeriod'][number]
    >();
    const facultiesByCode = new Map<
      string,
      FacultyGroup & {
        classesByCohort: Map<
          string,
          ClassGroup & {
            studentsById: Map<number, ClassGroup['students'][number]>;
          }
        >;
      }
    >();
    const affectedStudents = new Set<number>();

    for (const record of records) {
      const slot = record.session.timetableSlot;
      const periodLabel = slot
        ? formatPeriod(slot.startMinute, slot.endMinute)
        : null;
      const event = eventsById.get(record.sessionId) ?? {
        sessionId: record.sessionId,
        title: record.session.title,
        openAt: record.session.openAt.toISOString(),
        periodLabel,
        absenceCount: 0,
      };
      event.absenceCount += 1;
      eventsById.set(record.sessionId, event);

      const periodKey = slot
        ? `${slot.startMinute}:${slot.endMinute}`
        : 'unassigned';
      const period = periodsByKey.get(periodKey) ?? {
        label: periodLabel ?? 'Không gắn tiết học',
        startMinute: slot?.startMinute ?? null,
        endMinute: slot?.endMinute ?? null,
        absenceCount: 0,
      };
      period.absenceCount += 1;
      periodsByKey.set(periodKey, period);

      const cohort = record.user.cohort?.trim() || null;
      const facultyInfo = resolveFacultyFromCohort(cohort);
      const facultyKey = facultyInfo.code ?? 'unassigned';
      let faculty = facultiesByCode.get(facultyKey);
      if (!faculty) {
        faculty = {
          facultyCode: facultyInfo.code,
          name: facultyInfo.name,
          absenceCount: 0,
          classes: [],
          classesByCohort: new Map(),
        };
        facultiesByCode.set(facultyKey, faculty);
      }
      faculty.absenceCount += 1;

      const classKey = JSON.stringify(cohort?.toLocaleUpperCase('vi') ?? null);
      let classGroup = faculty.classesByCohort.get(classKey);
      if (!classGroup) {
        classGroup = {
          cohort,
          name: cohort ?? 'Chưa phân lớp',
          absenceCount: 0,
          students: [],
          studentsById: new Map(),
        };
        faculty.classesByCohort.set(classKey, classGroup);
      }
      classGroup.absenceCount += 1;

      let student = classGroup.studentsById.get(record.userId);
      if (!student) {
        student = {
          userId: record.userId,
          userCode: record.user.code,
          fullname: record.user.fullname,
          absenceCount: 0,
          events: [],
        };
        classGroup.studentsById.set(record.userId, student);
      }
      student.absenceCount += 1;
      student.events.push({
        sessionId: record.sessionId,
        title: record.session.title,
        openAt: record.session.openAt.toISOString(),
        periodLabel,
        absenceCount: 1,
        note:
          noteBySessionUser.get(`${record.sessionId}:${record.userId}`) ?? null,
      });
      affectedStudents.add(record.userId);
    }

    const byEvent = [...eventsById.values()].sort(
      (left, right) =>
        right.absenceCount - left.absenceCount ||
        Date.parse(right.openAt) - Date.parse(left.openAt),
    );
    const byPeriod = [...periodsByKey.values()].sort(
      (left, right) =>
        (left.startMinute ?? Number.MAX_SAFE_INTEGER) -
        (right.startMinute ?? Number.MAX_SAFE_INTEGER),
    );
    const faculties = [...facultiesByCode.values()]
      .map((faculty) => {
        const classes = [...faculty.classesByCohort.values()]
          .map((classGroup) => ({
            cohort: classGroup.cohort,
            name: classGroup.name,
            absenceCount: classGroup.absenceCount,
            students: [...classGroup.studentsById.values()]
              .map((student) => ({
                ...student,
                events: student.events.sort(
                  (left, right) =>
                    Date.parse(right.openAt) - Date.parse(left.openAt),
                ),
              }))
              .sort(
                (left, right) =>
                  right.absenceCount - left.absenceCount ||
                  left.fullname.localeCompare(right.fullname, 'vi'),
              ),
          }))
          .sort((left, right) => left.name.localeCompare(right.name, 'vi'));
        return {
          facultyCode: faculty.facultyCode,
          name: faculty.name,
          absenceCount: faculty.absenceCount,
          classes,
        };
      })
      .sort((left, right) => left.name.localeCompare(right.name, 'vi'));

    return {
      totalAbsences: records.length,
      affectedStudentCount: affectedStudents.size,
      affectedSessionCount: eventsById.size,
      byPeriod,
      byEvent,
      faculties,
    };
  }

  async reviewAttempt(
    sessionId: number,
    attemptId: number,
    reviewerId: number,
    reviewerRole: string,
    decision: AttendanceReviewDecision,
    note: string,
    reviewReason = 'OTHER',
  ): Promise<void> {
    await this.attendanceSessionsService.findByIdForUser(sessionId, {
      userId: reviewerId,
      role: reviewerRole,
    });

    const attempt = await this.prisma.attendanceAttempt.findFirst({
      where: { id: attemptId, sessionId },
    });
    if (!attempt) {
      throw new NotFoundException('Không tìm thấy lượt điểm danh cần xem xét');
    }
    if (attempt.result !== 'REVIEW') {
      throw new ConflictException('Lượt điểm danh này đã được xử lý');
    }

    const reviewedAt = new Date();
    await this.prisma.$transaction(async (transaction) => {
      const updateResult = await transaction.attendanceAttempt.updateMany({
        where: { id: attemptId, sessionId, result: 'REVIEW' },
        data: {
          result: decision,
          reviewedBy: reviewerId,
          reviewedAt,
          reviewNote: note,
          reviewReason,
        },
      });
      if (updateResult.count !== 1) {
        throw new ConflictException('Lượt điểm danh đã được xử lý trước đó');
      }

      const finalStatus = decision === 'APPROVED' ? 'present' : 'absent';

      await transaction.attendanceRecord.upsert({
        where: {
          sessionId_userId: { sessionId, userId: attempt.userId },
        },
        update: {
          status: finalStatus,
          deviceId: attempt.deviceId,
          checkedInAt: decision === 'APPROVED' ? attempt.serverTimestamp : null,
          latitude: attempt.latitude,
          longitude: attempt.longitude,
          accuracy: attempt.accuracy,
          distanceMeters: attempt.distanceToCenter,
          updatedBy: reviewerId,
        },
        create: {
          sessionId,
          userId: attempt.userId,
          status: finalStatus,
          deviceId: attempt.deviceId,
          checkedInAt: decision === 'APPROVED' ? attempt.serverTimestamp : null,
          latitude: attempt.latitude,
          longitude: attempt.longitude,
          accuracy: attempt.accuracy,
          distanceMeters: attempt.distanceToCenter,
          updatedBy: reviewerId,
        },
      });

      await transaction.attendanceHistoryEvent.create({
        data: {
          sessionId,
          userId: attempt.userId,
          actorId: reviewerId,
          attemptId,
          eventType: 'REVIEW_DECISION',
          status: finalStatus,
          attemptResult: decision,
          reasons: attempt.reasons,
          reviewReason,
          note,
        },
      });
    });
  }

  private toDetail(
    session: AttendanceSession,
    records: AttendanceRecord[],
    users: User[],
    attempts: AttendanceAttemptDto[],
    historyEvents: AttendanceHistoryEventDto[],
    unitNames: Map<number, string>,
    lecturerName: string | null,
  ): AttendanceSessionDetailResponse {
    const usersById = new Map(users.map((user) => [user.id, user]));
    const notesByUser = new Map<number, string>();
    for (const event of historyEvents) {
      if (event.note && !notesByUser.has(event.userId)) {
        notesByUser.set(event.userId, event.note);
      }
    }

    return {
      ...this.toSessionBase(session),
      lecturerName,
      plannedParticipants: null,

      participants: records.map((record) => {
        const user = usersById.get(record.userId);

        if (!user) {
          throw new Error(`User ${record.userId} not found`);
        }

        return {
          user: {
            id: user.id,
            code: user.code,
            role: user.role,
            fullname: user.fullname,
          },
          unitName:
            (user.unitId === null
              ? null
              : (unitNames.get(user.unitId) ?? null)) ??
            (user.cohort?.trim() || null),
          status: record.status,
          checkedInAt: record.checkedInAt?.toISOString() ?? null,
          updatedAt: record.updatedAt.toISOString(),
          distanceMeters: record.distanceMeters,
          deviceId: record.deviceId,
          note: notesByUser.get(record.userId) ?? null,
        };
      }),

      attempts,
      historyEvents,
    };
  }

  async getMySessions(userId: number): Promise<MyAttendanceSessionResponse[]> {
    const records = await this.attendanceRecordsService.findByUser(userId);

    if (records.length === 0) return [];

    const sessionIds = records.map((r) => r.sessionId);
    const sessions = await this.attendanceSessionsService.findByIds(sessionIds);

    return this.toMySessionsResponse(sessions, records);
  }

  private toMySessionsResponse(
    sessions: AttendanceSession[],
    records: AttendanceRecord[],
  ): MyAttendanceSessionResponse[] {
    const recordBySessionId = new Map(
      records.map((record) => [record.sessionId, record]),
    );

    return sessions.map((session) => {
      const record = recordBySessionId.get(session.id);

      if (!record) {
        throw new Error(`Record cho session ${session.id} không tồn tại`);
      }

      return {
        ...this.toSessionBase(session),
        lecturerName: session.courseSection?.lecturer?.fullname ?? null,
        myAttendance: {
          status: record.status,
          checkedInAt: record.checkedInAt?.toISOString() ?? null,
        },
      };
    });
  }

  private toSessionBase(session: AttendanceSession): AttendanceSessionResponse {
    return {
      id: session.id,
      title: session.title,
      latitude: session.latitude,
      longitude: session.longitude,
      radius: session.radius,
      gpsAccuracyThreshold: session.gpsAccuracyThreshold ?? null,
      lecturerValidationRadius: session.lecturerValidationRadius ?? null,
      buildingId: session.buildingId ?? null,
      roomId: session.roomId ?? null,
      timetableSlotId: session.timetableSlotId ?? null,
      locationSource: session.locationSource ?? 'MANUAL',
      bleVerificationMode: session.bleVerificationMode ?? 'OPTIONAL',
      bleRssiThreshold: session.bleRssiThreshold ?? -75,
      openAt: session.openAt.toISOString(),
      closeAt: session.closeAt.toISOString(),
      status: session.status,
      location: {
        building: session.building ?? null,
        room: session.room ?? null,
      },
      courseSection: session.courseSection ?? null,
    };
  }
}
