import 'dotenv/config';

import { createHash, randomBytes } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  AccountStatus,
  AttendanceAttemptResult,
  AttendanceHistoryEventType,
  AttendanceStatus,
  DeviceTrustStatus,
  EnrollmentStatus,
  IntegrityProvider,
  LecturerLocationVerificationStatus,
  NotificationType,
  PrismaClient,
  RegistryLocationStatus,
  RegistryLocationType,
  Role,
  RoomStatus,
  SessionLocationSource,
  SessionStatus,
  WebhookDeliveryStatus,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import {
  createPostgresPoolConfig,
  parsePostgresPoolMax,
} from '../src/common/database/postgres-pool.config';

const DATABASE_NAME = 'gps_attendance_staging';
const DATABASE_PORT = '55432';
const PRODUCTION_DATABASE_NAME = 'gps_attendance';
const PRODUCTION_DATABASE_PORT = '5432';
const DEMO_PREFIX = 'DEMO';

const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex');

function assertSeedTarget(): {
  mode: 'staging' | 'production';
  target: string;
} {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  const target = new URL(databaseUrl);
  const databaseName = target.pathname.replace(/^\/+/, '').split('?')[0];
  if (process.argv.includes('--production')) {
    if (
      target.hostname !== 'localhost' ||
      target.port !== PRODUCTION_DATABASE_PORT ||
      databaseName !== PRODUCTION_DATABASE_NAME
    ) {
      throw new Error(
        `Refusing non-production target ${target.hostname}:${target.port}/${databaseName}`,
      );
    }
    if (process.env.PRODUCTION_DEMO_CONFIRM_WRITE !== 'YES') {
      throw new Error(
        'Set PRODUCTION_DEMO_CONFIRM_WRITE=YES to seed production',
      );
    }
    return {
      mode: 'production',
      target: `${target.hostname}:${target.port}/${databaseName}`,
    };
  }

  if (
    target.hostname !== 'localhost' ||
    target.port !== DATABASE_PORT ||
    databaseName !== DATABASE_NAME
  ) {
    throw new Error(
      `Refusing non-staging target ${target.hostname}:${target.port}/${databaseName}`,
    );
  }
  if (process.env.STAGING_DEMO_CONFIRM_WRITE !== 'YES') {
    throw new Error('Set STAGING_DEMO_CONFIRM_WRITE=YES to seed staging');
  }
  return {
    mode: 'staging',
    target: `${target.hostname}:${target.port}/${databaseName}`,
  };
}

async function seedDemoData(): Promise<void> {
  const seedTarget = assertSeedTarget();
  const isProduction = seedTarget.mode === 'production';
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
        'gps-attendance-seed-demo',
      ),
    ),
  });

  try {
    const counts = await prisma.$transaction(async (tx) => {
      const now = new Date();
      const unit = await tx.unit.upsert({
        where: { externalCode: `${DEMO_PREFIX}-UNIT-001` },
        update: {},
        create: {
          externalCode: `${DEMO_PREFIX}-UNIT-001`,
          name: `${DEMO_PREFIX} Khoa Công nghệ`,
          level: 0,
        },
      });

      const term = await tx.academicTerm.upsert({
        where: {
          academicYear_semester: {
            academicYear: 'DEMO-2026-2027',
            semester: 1,
          },
        },
        update: {},
        create: {
          name: `${DEMO_PREFIX} Học kỳ 1`,
          academicYear: 'DEMO-2026-2027',
          semester: 1,
          startDate: new Date('2026-09-01T00:00:00.000Z'),
          endDate: new Date('2027-01-31T00:00:00.000Z'),
        },
      });

      const campus = await tx.campus.upsert({
        where: { code: `${DEMO_PREFIX}-CAMPUS-001` },
        update: {},
        create: {
          code: `${DEMO_PREFIX}-CAMPUS-001`,
          name: `${DEMO_PREFIX} Cơ sở`,
        },
      });

      const building = await tx.building.upsert({
        where: { code: `${DEMO_PREFIX}-BUILDING-001` },
        update: {},
        create: {
          campusId: campus.id,
          code: `${DEMO_PREFIX}-BUILDING-001`,
          name: `${DEMO_PREFIX} Tòa nhà A`,
          latitude: 11.9404,
          longitude: 108.4583,
          geofenceRadius: 100,
          gpsAccuracyThreshold: 50,
          lecturerValidationRadius: 150,
          type: RegistryLocationType.BUILDING,
          verified: !isProduction,
          status: isProduction
            ? RegistryLocationStatus.INACTIVE
            : RegistryLocationStatus.ACTIVE,
        },
      });

      const admin = await tx.user.upsert({
        where: { code: `${DEMO_PREFIX}-ADMIN-001` },
        update: {},
        create: {
          code: `${DEMO_PREFIX}-ADMIN-001`,
          role: Role.admin,
          fullname: `${DEMO_PREFIX} Quản trị viên`,
          email: 'demo-admin@example.invalid',
          unitId: unit.id,
        },
      });
      const lecturer = await tx.user.upsert({
        where: { code: `${DEMO_PREFIX}-LECTURER-001` },
        update: {},
        create: {
          code: `${DEMO_PREFIX}-LECTURER-001`,
          role: Role.organizer,
          fullname: `${DEMO_PREFIX} Giảng viên`,
          email: 'demo-lecturer@example.invalid',
          unitId: unit.id,
        },
      });
      const student = await tx.user.upsert({
        where: { code: `${DEMO_PREFIX}-STUDENT-001` },
        update: {},
        create: {
          code: `${DEMO_PREFIX}-STUDENT-001`,
          role: Role.participant,
          fullname: `${DEMO_PREFIX} Sinh viên`,
          email: 'demo-student@example.invalid',
          unitId: unit.id,
        },
      });
      if (!admin || !lecturer || !student) {
        throw new Error('Could not create demo users');
      }

      const account =
        (await tx.account.findUnique({
          where: { username: `${DEMO_PREFIX.toLowerCase()}-admin` },
        })) ??
        (await tx.account.create({
          data: {
            username: `${DEMO_PREFIX.toLowerCase()}-admin`,
            passwordHash: await bcrypt.hash(
              randomBytes(32).toString('hex'),
              10,
            ),
            status: AccountStatus.disabled,
            userId: admin.id,
          },
        }));

      const refreshTokenHash = sha256(`${DEMO_PREFIX}-REVOKED-REFRESH-TOKEN`);
      const refreshSession =
        (await tx.refreshSession.findUnique({
          where: { tokenHash: refreshTokenHash },
        })) ??
        (await tx.refreshSession.create({
          data: {
            tokenHash: refreshTokenHash,
            jti: 'de000000-0000-4000-8000-000000000001',
            familyId: 'de000000-0000-4000-8000-000000000002',
            accountId: account.id,
            expiresAt: new Date(now.getTime() - 60_000),
            revokedAt: new Date(now.getTime() - 120_000),
          },
        }));

      const tag =
        (await tx.tag.findFirst({
          where: { name: `${DEMO_PREFIX} Cohort`, ownerId: admin.id },
        })) ??
        (await tx.tag.create({
          data: { name: `${DEMO_PREFIX} Cohort`, ownerId: admin.id },
        }));
      await tx.userTag.upsert({
        where: { tagId_userId: { tagId: tag.id, userId: student.id } },
        update: {},
        create: { tagId: tag.id, userId: student.id },
      });

      const course = await tx.course.upsert({
        where: { code: `${DEMO_PREFIX}-COURSE-001` },
        update: {},
        create: {
          code: `${DEMO_PREFIX}-COURSE-001`,
          name: `${DEMO_PREFIX} Nhập môn hệ thống`,
          credits: 3,
          unitId: unit.id,
          isActive: !isProduction,
        },
      });

      const room = await tx.room.upsert({
        where: { code: `${DEMO_PREFIX}-ROOM-001` },
        update: {},
        create: {
          code: `${DEMO_PREFIX}-ROOM-001`,
          name: `${DEMO_PREFIX} Phòng 101`,
          building: building.name,
          buildingId: building.id,
          floor: '1',
          status: isProduction ? RoomStatus.INACTIVE : RoomStatus.ACTIVE,
          latitude: 11.9404,
          longitude: 108.4583,
        },
      });

      const section = await tx.courseSection.upsert({
        where: {
          termId_code: { termId: term.id, code: `${DEMO_PREFIX}-SECTION-001` },
        },
        update: {},
        create: {
          code: `${DEMO_PREFIX}-SECTION-001`,
          courseId: course.id,
          termId: term.id,
          lecturerId: lecturer.id,
          roomId: room.id,
          capacity: 30,
        },
      });

      await tx.classEnrollment.upsert({
        where: {
          courseSectionId_userId: {
            courseSectionId: section.id,
            userId: student.id,
          },
        },
        update: {},
        create: {
          courseSectionId: section.id,
          userId: student.id,
          status: EnrollmentStatus.active,
        },
      });

      const slot =
        (await tx.timetableSlot.findFirst({
          where: { courseSectionId: section.id, dayOfWeek: 1 },
        })) ??
        (await tx.timetableSlot.create({
          data: {
            courseSectionId: section.id,
            dayOfWeek: 1,
            scheduledDate: new Date('2026-12-07T00:00:00.000Z'),
            startMinute: 480,
            endMinute: 600,
            roomId: room.id,
          },
        }));

      const integrationName = `${DEMO_PREFIX} Inactive Integration`;
      const integrationClient =
        (await tx.integrationClient.findFirst({
          where: { name: integrationName },
        })) ??
        (await tx.integrationClient.create({
          data: {
            name: integrationName,
            apiKeyHash: sha256(`${DEMO_PREFIX}-INACTIVE-API-KEY`),
            webhookUrl: 'https://example.invalid/demo-webhook',
            webhookSecret: randomBytes(32).toString('hex'),
            isActive: false,
          },
        }));

      const sessionExternalId = `${DEMO_PREFIX}-SESSION-001`;
      const session =
        (await tx.attendanceSession.findFirst({
          where: {
            integrationClientId: integrationClient.id,
            externalId: sessionExternalId,
          },
        })) ??
        (await tx.attendanceSession.create({
          data: {
            title: `${DEMO_PREFIX} Buổi học minh họa`,
            latitude: 11.9404,
            longitude: 108.4583,
            radius: 100,
            gpsAccuracyThreshold: 50,
            lecturerValidationRadius: 150,
            openAt: new Date(now.getTime() - 90 * 60_000),
            closeAt: new Date(now.getTime() - 30 * 60_000),
            finalizedAt: new Date(now.getTime() - 30 * 60_000),
            status: SessionStatus.closed,
            createdBy: lecturer.id,
            courseSectionId: section.id,
            buildingId: building.id,
            roomId: room.id,
            timetableSlotId: slot.id,
            locationSource: SessionLocationSource.BUILDING_REGISTRY,
            integrationClientId: integrationClient.id,
            externalId: sessionExternalId,
          },
        }));

      const deviceId = `${DEMO_PREFIX}-DEVICE-001`;
      const device = await tx.registeredDevice.upsert({
        where: {
          userId_deviceId: { userId: student.id, deviceId },
        },
        update: {},
        create: {
          userId: student.id,
          deviceId,
          platform: 'android',
          model: `${DEMO_PREFIX} Emulator`,
          trustStatus: DeviceTrustStatus.UNVERIFIED,
        },
      });

      const attemptQueueId = 'de000000-0000-4000-8000-000000000003';
      const attempt = await tx.attendanceAttempt.upsert({
        where: { queueId: attemptQueueId },
        update: {},
        create: {
          queueId: attemptQueueId,
          sessionId: session.id,
          userId: student.id,
          latitude: 11.9404,
          longitude: 108.4583,
          accuracy: 10,
          distanceToCenter: 0,
          deviceId,
          isMockLocation: false,
          result: AttendanceAttemptResult.APPROVED,
          reasons: [`${DEMO_PREFIX}_SYNTHETIC_DATA`],
        },
      });

      await tx.attendanceRecord.upsert({
        where: {
          sessionId_userId: { sessionId: session.id, userId: student.id },
        },
        update: {},
        create: {
          sessionId: session.id,
          userId: student.id,
          status: AttendanceStatus.present,
          deviceId,
          checkedInAt: new Date(now.getTime() - 45 * 60_000),
          latitude: 11.9404,
          longitude: 108.4583,
          accuracy: 10,
          distanceMeters: 0,
        },
      });

      await tx.attendanceHistoryEvent.upsert({
        where: { sourceKey: `${DEMO_PREFIX}-HISTORY-001` },
        update: {},
        create: {
          sourceKey: `${DEMO_PREFIX}-HISTORY-001`,
          sessionId: session.id,
          userId: student.id,
          actorId: lecturer.id,
          attemptId: attempt.id,
          eventType: AttendanceHistoryEventType.RECORD_UPDATED,
          status: AttendanceStatus.present,
          attemptResult: AttendanceAttemptResult.APPROVED,
          reasons: [`${DEMO_PREFIX}_SYNTHETIC_DATA`],
        },
      });

      const existingVerification =
        await tx.lecturerLocationVerification.findFirst({
          where: { sessionId: session.id, lecturerId: lecturer.id },
        });
      if (!existingVerification) {
        await tx.lecturerLocationVerification.create({
          data: {
            sessionId: session.id,
            lecturerId: lecturer.id,
            latitude: 11.9404,
            longitude: 108.4583,
            accuracy: 10,
            clientTimestamp: new Date(now.getTime() - 90 * 60_000),
            distanceMeters: 0,
            status: LecturerLocationVerificationStatus.PASS,
            reasons: [`${DEMO_PREFIX}_SYNTHETIC_DATA`],
          },
        });
      }

      const integritySourceKey = `${DEMO_PREFIX}-INTEGRITY-001`;
      await tx.deviceIntegrityCheck.upsert({
        where: { sourceKey: integritySourceKey },
        update: {},
        create: {
          sourceKey: integritySourceKey,
          userId: student.id,
          registeredDeviceId: device.id,
          sessionId: session.id,
          provider: IntegrityProvider.PLAY_INTEGRITY,
          verdict: `${DEMO_PREFIX}_STUB_NOT_VERIFIED`,
          reasons: [`${DEMO_PREFIX}_SYNTHETIC_DATA_NOT_ATTESTED`],
        },
      });

      const notificationTitle = `${DEMO_PREFIX} Thông báo minh họa`;
      const notification =
        (await tx.notification.findFirst({
          where: { title: notificationTitle, createdBy: admin.id },
        })) ??
        (await tx.notification.create({
          data: {
            type: NotificationType.SYSTEM,
            title: notificationTitle,
            message: `${DEMO_PREFIX} Dữ liệu thông báo tổng hợp, không gửi push.`,
            sessionId: session.id,
            createdBy: admin.id,
          },
        }));

      await tx.userNotificationState.upsert({
        where: {
          notificationId_userId: {
            notificationId: notification.id,
            userId: student.id,
          },
        },
        update: {},
        create: {
          notificationId: notification.id,
          userId: student.id,
          deliveredAt: now,
          readAt: now,
        },
      });

      const pushToken = 'DEMO-invalid-token-not-for-delivery';
      await tx.pushToken.upsert({
        where: { token: pushToken },
        update: {},
        create: {
          userId: student.id,
          token: pushToken,
          platform: 'android',
          deviceId,
        },
      });

      const webhookEventType = `${DEMO_PREFIX}.session.finalized`;
      await tx.webhookDelivery.upsert({
        where: {
          integrationClientId_sessionId_eventType: {
            integrationClientId: integrationClient.id,
            sessionId: session.id,
            eventType: webhookEventType,
          },
        },
        update: {},
        create: {
          integrationClientId: integrationClient.id,
          sessionId: session.id,
          eventType: webhookEventType,
          payload: { label: DEMO_PREFIX, synthetic: true },
          status: WebhookDeliveryStatus.delivered,
          attempts: 1,
          lastStatusCode: 204,
          deliveredAt: now,
        },
      });

      const qrTokenHash = sha256(`${DEMO_PREFIX}-EXPIRED-QR-CHALLENGE`);
      const existingChallenge = await tx.$queryRaw<Array<{ id: number }>>`
        SELECT id FROM "session_qr_challenges"
        WHERE token_hash = ${qrTokenHash}
        LIMIT 1
      `;
      if (existingChallenge.length === 0) {
        await tx.$executeRaw`
          INSERT INTO "session_qr_challenges"
            (session_id, issued_by, token_hash, expires_at)
          VALUES
            (${session.id}, ${lecturer.id}, ${qrTokenHash}, ${new Date(now.getTime() - 60_000)})
        `;
      }

      await tx.auditLog.upsert({
        where: { sourceKey: `${DEMO_PREFIX}-AUDIT-001` },
        update: {},
        create: {
          sourceKey: `${DEMO_PREFIX}-AUDIT-001`,
          actorUserId: admin.id,
          action: 'DEMO_SEED',
          entityType: 'STAGING_DATASET',
          entityId: `${DEMO_PREFIX}-001`,
          metadata: { synthetic: true, source: 'local-staging-demo' },
        },
      });

      const tableCounts = await tx.$queryRaw<
        Array<{ table_name: string; row_count: number }>
      >`
        SELECT table_name, row_count FROM (
          SELECT 'accounts'::text AS table_name, COUNT(*)::int AS row_count FROM accounts
          UNION ALL SELECT 'academic_terms', COUNT(*)::int FROM academic_terms
          UNION ALL SELECT 'attendance_attempts', COUNT(*)::int FROM attendance_attempts
          UNION ALL SELECT 'attendance_history_events', COUNT(*)::int FROM attendance_history_events
          UNION ALL SELECT 'attendance_records', COUNT(*)::int FROM attendance_records
          UNION ALL SELECT 'attendance_sessions', COUNT(*)::int FROM attendance_sessions
          UNION ALL SELECT 'audit_logs', COUNT(*)::int FROM audit_logs
          UNION ALL SELECT 'buildings', COUNT(*)::int FROM buildings
          UNION ALL SELECT 'campuses', COUNT(*)::int FROM campuses
          UNION ALL SELECT 'class_enrollments', COUNT(*)::int FROM class_enrollments
          UNION ALL SELECT 'course_sections', COUNT(*)::int FROM course_sections
          UNION ALL SELECT 'courses', COUNT(*)::int FROM courses
          UNION ALL SELECT 'device_integrity_checks', COUNT(*)::int FROM device_integrity_checks
          UNION ALL SELECT 'integration_clients', COUNT(*)::int FROM integration_clients
          UNION ALL SELECT 'lecturer_location_verifications', COUNT(*)::int FROM lecturer_location_verifications
          UNION ALL SELECT 'notifications', COUNT(*)::int FROM notifications
          UNION ALL SELECT 'push_tokens', COUNT(*)::int FROM push_tokens
          UNION ALL SELECT 'refresh_sessions', COUNT(*)::int FROM refresh_sessions
          UNION ALL SELECT 'registered_devices', COUNT(*)::int FROM registered_devices
          UNION ALL SELECT 'rooms', COUNT(*)::int FROM rooms
          UNION ALL SELECT 'session_qr_challenges', COUNT(*)::int FROM session_qr_challenges
          UNION ALL SELECT 'tags', COUNT(*)::int FROM tags
          UNION ALL SELECT 'timetable_slots', COUNT(*)::int FROM timetable_slots
          UNION ALL SELECT 'units', COUNT(*)::int FROM units
          UNION ALL SELECT 'user_notification_states', COUNT(*)::int FROM user_notification_states
          UNION ALL SELECT 'user_tags', COUNT(*)::int FROM user_tags
          UNION ALL SELECT 'users', COUNT(*)::int FROM users
          UNION ALL SELECT 'webhook_deliveries', COUNT(*)::int FROM webhook_deliveries
        ) AS counts
        ORDER BY table_name
      `;
      const emptyTables = tableCounts
        .filter(({ row_count }) => row_count === 0)
        .map(({ table_name }) => table_name);
      if (emptyTables.length > 0) {
        throw new Error(
          `Demo seed left empty tables: ${emptyTables.join(', ')}`,
        );
      }

      return tableCounts;
    });

    console.log(
      JSON.stringify({
        target: seedTarget.target,
        mode: seedTarget.mode,
        label: DEMO_PREFIX,
        tableCount: counts.length,
        emptyTables: 0,
        rowCounts: counts,
      }),
    );
  } finally {
    await prisma.$disconnect();
  }
}

seedDemoData().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : 'Staging demo seed failed',
  );
  process.exitCode = 1;
});
