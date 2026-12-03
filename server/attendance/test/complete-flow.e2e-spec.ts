/// <reference types="jest" />

import { Test, TestingModule } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { CommonErrorCode } from '@gps-attendance/shared';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter } from '../src/common/filters/api-exception.filter';
import { PrismaService } from '../src/common/database/prisma.service';
import { registerRequestIdHook } from '../src/common/middleware/request-id.hook';
import { AttendanceRecordsService } from '../src/attendance-record/attendance-records.service';
import { AttendanceSessionsService } from '../src/attendance-sessions/attendance-sessions.service';
import { RedisService } from '../src/redis/redis.service';
import { DeviceAttestationService } from '../src/common/device-attestation/device-attestation.service';
import { ATTENDANCE_RECORD_BUFFER } from '../src/attendance-record/attendance-record.token';
import type { IAttendanceRecordBuffer } from '../src/attendance-record/attendance-record.buffer';
import {
  attendanceSessionCacheKey,
  lecturerVerificationCacheKey,
} from '../src/attendance-sessions/attendance-session-cache';
import {
  deviceTrustCacheKey,
  deviceTrustWarmCacheKey,
} from '../src/device-trust/device-trust-cache';

describe('Complete End-to-End Workflow (e2e)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let studentToken: string;
  let createdSessionId: number;
  let studentUserId: number;
  let organizerUserId: number;

  const targetStudentCode = '2312686';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter({ bodyLimit: 1_048_576, skipMiddie: true }),
    );
    registerRequestIdHook(app);
    app.useGlobalFilters(new ApiExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        transformOptions: { enableImplicitConversion: false },
      }),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    prisma = app.get(PrismaService);

    // Chuẩn bị token thông qua JwtService để đảm bảo test ổn định không phụ thuộc biến seed password ngoài môi trường
    const lecturerUser = await prisma.user.findFirst({
      where: { role: 'organizer' },
    });
    expect(lecturerUser).toBeDefined();
    organizerUserId = lecturerUser!.id;

    const studentUser = await prisma.user.findFirst({
      where: { code: targetStudentCode },
    });
    expect(studentUser).toBeDefined();
    studentUserId = studentUser!.id;

    const jwtService = app.get(JwtService);
    const configService = app.get(ConfigService);
    const tokenOptions = {
      issuer: configService.get<string>('JWT_ISSUER') ?? 'gps-attendance',
      audience:
        configService.get<string>('JWT_AUDIENCE') ?? 'gps-attendance-app',
    };
    studentToken = jwtService.sign({
      sub: studentUser!.id,
      username: studentUser!.code,
      role: 'participant',
    }, tokenOptions);
  });

  afterAll(async () => {
    if (createdSessionId) {
      await app
        .get<IAttendanceRecordBuffer>(ATTENDANCE_RECORD_BUFFER)
        .clearSession(createdSessionId);
      const redisService = app.get(RedisService);
      await Promise.all([
        redisService.del(attendanceSessionCacheKey(createdSessionId)),
        redisService.del(lecturerVerificationCacheKey(createdSessionId)),
        redisService.del(
          deviceTrustCacheKey(studentUserId, 'E2E-FLOW-DEV-PHONE-99'),
        ),
      ]);
      await prisma.attendanceAttempt.deleteMany({
        where: { sessionId: createdSessionId },
      });
      await prisma.attendanceRecord.deleteMany({
        where: { sessionId: createdSessionId },
      });
      await prisma.attendanceSession.deleteMany({
        where: { id: createdSessionId },
      });
    }
    await app.close();
  });

  it('Bước 1: Chuẩn bị phiên và roster đã được pre-warm vào Redis', async () => {
    const now = new Date();
    const openAt = new Date(now.getTime() - 1000 * 60 * 5).toISOString(); // Mở từ 5 phút trước
    const closeAt = new Date(now.getTime() + 1000 * 60 * 55).toISOString(); // Đóng sau 55 phút

    const session = await prisma.attendanceSession.create({
      data: {
        title: 'Buổi học E2E - Lập trình Hệ thống',
        latitude: 11.9545,
        longitude: 108.4452,
        radius: 100,
        openAt: new Date(openAt),
        closeAt: new Date(closeAt),
        createdBy: organizerUserId,
      },
    });
    createdSessionId = session.id;
    await prisma.attendanceRecord.create({
      data: {
        sessionId: createdSessionId,
        userId: studentUserId,
        status: 'absent',
      },
    });
    await app.get(AttendanceSessionsService).findById(createdSessionId);
    await app
      .get(AttendanceRecordsService)
      .initializeBufferForSession(createdSessionId, [studentUserId]);

    const redisService = app.get(RedisService);
    await Promise.all([
      redisService.set(
        deviceTrustCacheKey(studentUserId, 'E2E-FLOW-DEV-PHONE-99'),
        'TRUSTED',
        { ttlSec: 7200 },
      ),
      redisService.set(deviceTrustWarmCacheKey(studentUserId), '1', {
        ttlSec: 7200,
      }),
    ]);

    jest
      .spyOn(app.get(DeviceAttestationService), 'isAuthorizedLoadTestToken')
      .mockImplementation((token) => token === 'e2e-valid-token');
  });

  it('Bước 2: Sinh viên xem danh sách buổi học của mình qua /v0/attendance-sessions/mine', async () => {
    const res = await request(app.getHttpServer())
      .get('/v0/attendance-sessions/mine')
      .set('Authorization', `Bearer ${studentToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);

    const sessionFound = res.body.data.find(
      (s: any) => s.id === createdSessionId,
    );
    expect(sessionFound).toBeDefined();
    expect(sessionFound.status).toBe('open');
  });

  it('Bước 3: Sinh viên gửi điểm danh hợp lệ (GPS trong bán kính, không mock)', async () => {
    // Tọa độ cách tâm ~15m
    const studentLat = 11.9545 + 0.0001;
    const studentLon = 108.4452;

    const res = await request(app.getHttpServer())
      .post('/v0/attendance/check-in')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        sessionId: createdSessionId,
        location: {
          latitude: studentLat,
          longitude: studentLon,
          accuracy: 10,
          timestamp: Date.now(),
          isMockLocation: false,
        },
        device: {
          deviceId: 'E2E-FLOW-DEV-PHONE-99',
          platform: 'android',
          model: 'Pixel 9 Pro',
        },
        integrity: { integrityToken: 'e2e-valid-token' },
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('VALID');
  });

  it('returns the standard API error for an invalid check-in schema', async () => {
    const response = await request(app.getHttpServer())
      .post('/v0/attendance/check-in')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        sessionId: createdSessionId,
        location: {
          latitude: 11.9545,
          longitude: 108.4452,
          accuracy: 101,
          timestamp: Date.now(),
          isMockLocation: false,
        },
        device: {
          deviceId: 'E2E-FLOW-DEV-PHONE-99',
          platform: 'android',
          model: 'Pixel 9 Pro',
        },
        integrity: { integrityToken: 'e2e-valid-token' },
      });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      success: false,
      code: CommonErrorCode.VALIDATION_ERROR,
    });
  });

  it('Bước 4: Xác minh kết quả được ghi vào Redis buffer và attempt được lưu', async () => {
    const record = await app
      .get(AttendanceRecordsService)
      .getBufferedBySessionAndUser(createdSessionId, studentUserId);

    expect(record).toBeDefined();
    expect(record!.status).toBe('present');
    expect(record!.checkedInAt).not.toBeNull();
    expect(record!.deviceId).toBe('E2E-FLOW-DEV-PHONE-99');
    expect(Number(record!.distanceMeters)).toBeLessThan(100);

    let attempt: { result: string | null; reasons: string[] } | null = null;
    for (let retry = 0; retry < 100 && !attempt; retry += 1) {
      attempt = await prisma.attendanceAttempt.findFirst({
        where: { sessionId: createdSessionId, userId: studentUserId },
        orderBy: { createdAt: 'desc' },
      });
      if (!attempt) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    expect(attempt?.result).toBe('APPROVED');
    expect(attempt?.reasons).toHaveLength(0);
  }, 15_000);
});
