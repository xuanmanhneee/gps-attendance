import 'dotenv/config';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, Role } from '@prisma/client';
import {
  createPostgresPoolConfig,
  parsePostgresPoolMax,
} from '../src/common/database/postgres-pool.config';

const DATABASE_NAME = 'gps_attendance';
const SAMPLE_UNIT_CODE = 'TEST-UNIT-001';
const SAMPLE_UNIT_NAME = 'TEST - Đơn vị mẫu';
const SAMPLE_COURSE_CODE = 'TEST-COURSE-001';
const SAMPLE_COURSE_NAME = 'TEST - Môn học mẫu';
const SAMPLE_TERM_YEAR = 'TEST-2026';
const SAMPLE_TERM_NAME = 'TEST - Học kỳ mẫu';
const SAMPLE_SECTION_CODE = 'TEST-SECTION-001';
const STUDENT_COUNT = 60;

const students = Array.from({ length: STUDENT_COUNT }, (_, index) => {
  const number = String(index + 1).padStart(3, '0');
  return {
    code: `TEST-STU-${number}`,
    fullname: `TEST Sinh viên ${number}`,
    role: Role.participant,
  };
});

const lecturer = {
  code: 'TEST-LECT-001',
  fullname: 'TEST Giảng viên mẫu',
  role: Role.organizer,
};

function isApplyMode(): boolean {
  return process.argv.includes('--apply');
}

function assertTargetIsExpected(apply: boolean): void {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  const target = new URL(databaseUrl);
  const databaseName = target.pathname.replace(/^\/+/, '').split('?')[0];
  if (target.hostname !== 'localhost' || databaseName !== DATABASE_NAME) {
    throw new Error(
      `Refusing to use unexpected database target ${target.hostname}/${databaseName}`,
    );
  }

  if (apply && process.env.SAMPLE_DATA_CONFIRM_PRODUCTION_WRITE !== 'YES') {
    throw new Error(
      'Set SAMPLE_DATA_CONFIRM_PRODUCTION_WRITE=YES to apply sample data',
    );
  }

  console.log(
    JSON.stringify({
      mode: apply ? 'apply' : 'dry-run',
      target: `${target.hostname}/${databaseName}`,
      accountsCreated: 0,
    }),
  );
}

async function main(): Promise<void> {
  const apply = isApplyMode();
  assertTargetIsExpected(apply);
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');

  const prisma = new PrismaClient({
    adapter: new PrismaPg(
      createPostgresPoolConfig(
        databaseUrl,
        parsePostgresPoolMax(
          process.env.PERF_DB_POOL_TOOL_MAX,
          'PERF_DB_POOL_TOOL_MAX',
          1,
        ),
        'gps-attendance-seed-sample',
      ),
    ),
  });

  try {
    const result = await prisma.$transaction(async (tx) => {
      const unit = await tx.unit.findUnique({
        where: { externalCode: SAMPLE_UNIT_CODE },
      });
      const term = await tx.academicTerm.findUnique({
        where: {
          academicYear_semester: {
            academicYear: SAMPLE_TERM_YEAR,
            semester: 1,
          },
        },
      });
      const course = await tx.course.findUnique({
        where: { code: SAMPLE_COURSE_CODE },
      });
      const users = await tx.user.findMany({
        where: {
          code: { in: [lecturer.code, ...students.map(({ code }) => code)] },
        },
        select: {
          id: true,
          code: true,
          fullname: true,
          role: true,
          unitId: true,
        },
      });
      const matchingSections = await tx.courseSection.findMany({
        where: { code: SAMPLE_SECTION_CODE },
        select: { id: true, courseId: true, termId: true, lecturerId: true },
      });

      const conflicts: string[] = [];
      if (unit && unit.name !== SAMPLE_UNIT_NAME) {
        conflicts.push(`unit ${SAMPLE_UNIT_CODE} has a different name`);
      }
      if (term && term.name !== SAMPLE_TERM_NAME) {
        conflicts.push(
          `academic term ${SAMPLE_TERM_YEAR} has a different name`,
        );
      }
      if (
        course &&
        (course.name !== SAMPLE_COURSE_NAME ||
          (unit ? course.unitId !== unit.id : course.unitId !== null))
      ) {
        conflicts.push(`course ${SAMPLE_COURSE_CODE} has different data`);
      }
      if (users.length > 0 && !unit) {
        conflicts.push('sample users exist but the sample unit is missing');
      }

      const expectedUsers = new Map(
        [lecturer, ...students].map((user) => [user.code, user]),
      );
      for (const user of users) {
        const expected = expectedUsers.get(user.code);
        if (
          !expected ||
          user.fullname !== expected.fullname ||
          user.role !== expected.role ||
          user.unitId !== unit?.id
        ) {
          conflicts.push(`user ${user.code} has different data`);
        }
      }

      if (matchingSections.length > 1) {
        conflicts.push(`multiple sections use code ${SAMPLE_SECTION_CODE}`);
      }
      const section = matchingSections[0];
      if (
        section &&
        (!course ||
          !term ||
          section.courseId !== course.id ||
          section.termId !== term.id ||
          section.lecturerId !==
            users.find(({ code }) => code === lecturer.code)?.id)
      ) {
        conflicts.push(`section ${SAMPLE_SECTION_CODE} has different data`);
      }
      if (conflicts.length > 0) {
        throw new Error(`Sample-data conflict: ${conflicts.join('; ')}`);
      }

      const existingUserIds = users.map(({ id }) => id);
      const existingEnrollments =
        section && existingUserIds.length > 0
          ? await tx.classEnrollment.findMany({
              where: {
                courseSectionId: section.id,
                userId: { in: existingUserIds },
              },
              select: { userId: true, status: true },
            })
          : [];
      if (existingEnrollments.some(({ status }) => status !== 'active')) {
        throw new Error(
          'Sample-data conflict: an existing sample enrollment is not active',
        );
      }

      const existingEnrollmentIds = new Set(
        existingEnrollments.map(({ userId }) => userId),
      );
      const planned = {
        units: unit ? 0 : 1,
        academicTerms: term ? 0 : 1,
        courses: course ? 0 : 1,
        users: STUDENT_COUNT + 1 - users.length,
        courseSections: section ? 0 : 1,
        classEnrollments: section
          ? STUDENT_COUNT -
            students.filter((student) => {
              const user = users.find(({ code }) => code === student.code);
              return user && existingEnrollmentIds.has(user.id);
            }).length
          : STUDENT_COUNT,
      };

      if (!apply) {
        return { planned, existing: { sampleUsers: users.length } };
      }

      if (!unit) {
        await tx.unit.createMany({
          data: [
            {
              externalCode: SAMPLE_UNIT_CODE,
              name: SAMPLE_UNIT_NAME,
              parentId: null,
              level: 0,
            },
          ],
          skipDuplicates: true,
        });
      }
      const resolvedUnit = await tx.unit.findUniqueOrThrow({
        where: { externalCode: SAMPLE_UNIT_CODE },
      });

      if (!term) {
        await tx.academicTerm.createMany({
          data: [
            {
              name: SAMPLE_TERM_NAME,
              academicYear: SAMPLE_TERM_YEAR,
              semester: 1,
              startDate: new Date('2026-09-01T00:00:00.000Z'),
              endDate: new Date('2027-01-31T00:00:00.000Z'),
            },
          ],
          skipDuplicates: true,
        });
      }
      const resolvedTerm = await tx.academicTerm.findUniqueOrThrow({
        where: {
          academicYear_semester: {
            academicYear: SAMPLE_TERM_YEAR,
            semester: 1,
          },
        },
      });

      if (!course) {
        await tx.course.createMany({
          data: [
            {
              code: SAMPLE_COURSE_CODE,
              name: SAMPLE_COURSE_NAME,
              credits: 3,
              unitId: resolvedUnit.id,
            },
          ],
          skipDuplicates: true,
        });
      }
      const resolvedCourse = await tx.course.findUniqueOrThrow({
        where: { code: SAMPLE_COURSE_CODE },
      });

      await tx.user.createMany({
        data: [lecturer, ...students].map((user) => ({
          ...user,
          unitId: resolvedUnit.id,
        })),
        skipDuplicates: true,
      });
      const resolvedUsers = await tx.user.findMany({
        where: {
          code: { in: [lecturer.code, ...students.map(({ code }) => code)] },
        },
        select: {
          id: true,
          code: true,
          role: true,
          fullname: true,
          unitId: true,
        },
      });
      if (resolvedUsers.length !== STUDENT_COUNT + 1) {
        throw new Error('Could not resolve all expected sample users');
      }

      const resolvedLecturer = resolvedUsers.find(
        ({ code }) => code === lecturer.code,
      );
      if (!resolvedLecturer) {
        throw new Error('Sample lecturer was not created');
      }

      if (!section) {
        await tx.courseSection.createMany({
          data: [
            {
              code: SAMPLE_SECTION_CODE,
              courseId: resolvedCourse.id,
              termId: resolvedTerm.id,
              lecturerId: resolvedLecturer.id,
              capacity: STUDENT_COUNT,
            },
          ],
          skipDuplicates: true,
        });
      }
      const resolvedSection = await tx.courseSection.findFirst({
        where: {
          termId: resolvedTerm.id,
          code: SAMPLE_SECTION_CODE,
        },
      });
      if (!resolvedSection) {
        throw new Error('Sample course section was not created');
      }

      const enrollmentResult = await tx.classEnrollment.createMany({
        data: resolvedUsers
          .filter(({ code }) => code !== lecturer.code)
          .map(({ id }) => ({
            courseSectionId: resolvedSection.id,
            userId: id,
          })),
        skipDuplicates: true,
      });

      return {
        created: {
          units: planned.units,
          academicTerms: planned.academicTerms,
          courses: planned.courses,
          users: planned.users,
          courseSections: planned.courseSections,
          classEnrollments: enrollmentResult.count,
        },
        accountsCreated: 0,
      };
    });

    console.log(JSON.stringify(result));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : 'Sample-data seed failed',
  );
  process.exitCode = 1;
});
