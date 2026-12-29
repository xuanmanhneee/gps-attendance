import {
  KafkaAttendanceConsumerService,
  type ParsedCdcMessage,
} from './kafka-attendance-consumer.service';

const makeEvent = (eventId: string, withAttestation = true): ParsedCdcMessage => ({
  eventId,
  eventType: 'AttendanceCheckedIn',
  topic: 'attendance.events',
  payload: {
    attemptId: 101,
    attemptQueueId: eventId,
    sessionId: 8,
    userId: 24,
    latitude: 11.95,
    longitude: 108.44,
    accuracy: 10,
    distanceToCenter: 15,
    deviceId: 'device-24',
    isMockLocation: false,
    createdAt: '2026-12-27T14:00:00.000Z',
    result: 'APPROVED',
    reasons: [],
    attestation: withAttestation
      ? {
          provider: 'PLAY_INTEGRITY',
          verdict: 'PLAY_INTEGRITY_VERIFIED',
          reasons: [],
        }
      : null,
    record: {
      sessionId: 8,
      userId: 24,
      status: 'present',
      deviceId: 'device-24',
      checkedInAt: '2026-12-27T14:00:00.000Z',
      latitude: 11.95,
      longitude: 108.44,
      accuracy: 10,
      distanceMeters: 15,
      updatedBy: 24,
      reasons: [],
    },
  },
});

describe('KafkaAttendanceConsumerService', () => {
  it('writes processed_events, audit_logs, device_integrity_checks, and attendance_history_events in one ordered transaction', async () => {
    const callOrder: string[] = [];
    const tx = {
      processedEvent: {
        findMany: jest.fn(async () => {
          callOrder.push('processed.findMany');
          return [];
        }),
        createMany: jest.fn(async () => {
          callOrder.push('processed.createMany');
          return { count: 1 };
        }),
      },
      auditLog: {
        createMany: jest.fn(async () => {
          callOrder.push('auditLog.createMany');
          return { count: 2 };
        }),
      },
      registeredDevice: {
        findMany: jest.fn(async () => [
          { id: 44, userId: 24, deviceId: 'device-24' },
        ]),
      },
      deviceIntegrityCheck: {
        createMany: jest.fn(async () => {
          callOrder.push('deviceIntegrityCheck.createMany');
          return { count: 1 };
        }),
      },
      attendanceHistoryEvent: {
        createMany: jest.fn(async () => {
          callOrder.push('attendanceHistoryEvent.createMany');
          return { count: 2 };
        }),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const recordsService = {
      syncCommittedCheckIn: jest.fn().mockResolvedValue(undefined),
    };
    const consumer = new KafkaAttendanceConsumerService(
      prisma as never,
      recordsService as never,
    );

    const processed = await consumer.processEvents([
      makeEvent('11111111-1111-4111-8111-111111111111'),
    ]);

    expect(processed).toBe(1);
    expect(callOrder).toEqual([
      'processed.findMany',
      'processed.createMany',
      'auditLog.createMany',
      'deviceIntegrityCheck.createMany',
      'attendanceHistoryEvent.createMany',
    ]);
    expect(recordsService.syncCommittedCheckIn).toHaveBeenCalledTimes(1);
  });

  it('skips replayed events already recorded in processed_events', async () => {
    const id = '22222222-2222-4222-8222-222222222222';
    const tx = {
      processedEvent: {
        findMany: jest.fn().mockResolvedValue([{ eventId: id }]),
        createMany: jest.fn(),
      },
      auditLog: { createMany: jest.fn() },
      deviceIntegrityCheck: { createMany: jest.fn() },
      attendanceHistoryEvent: { createMany: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const recordsService = { syncCommittedCheckIn: jest.fn() };
    const consumer = new KafkaAttendanceConsumerService(
      prisma as never,
      recordsService as never,
    );

    const processed = await consumer.processEvents([makeEvent(id)]);

    expect(processed).toBe(0);
    expect(tx.processedEvent.createMany).not.toHaveBeenCalled();
    expect(tx.auditLog.createMany).not.toHaveBeenCalled();
    expect(tx.deviceIntegrityCheck.createMany).not.toHaveBeenCalled();
    expect(tx.attendanceHistoryEvent.createMany).not.toHaveBeenCalled();
    expect(recordsService.syncCommittedCheckIn).not.toHaveBeenCalled();
  });

  it('parses flat JSON Kafka messages cleanly', () => {
    const consumer = new KafkaAttendanceConsumerService(
      {} as never,
      {} as never,
    );
    const id = '33333333-3333-4333-8333-333333333333';
    const parsed = consumer.parseKafkaMessages('attendance.events', [
      {
        headers: {
          id: Buffer.from(id),
          eventType: Buffer.from('AttendanceCheckedIn'),
        },
        value: Buffer.from(JSON.stringify(makeEvent(id).payload)),
      } as never,
    ]);

    expect(parsed).toHaveLength(1);
    expect(parsed[0].eventId).toBe(id);
    expect(parsed[0].payload.result).toBe('APPROVED');
  });

  it('normalizes omitted empty arrays and null fields from Debezium EventRouter', () => {
    const consumer = new KafkaAttendanceConsumerService(
      {} as never,
      {} as never,
    );
    const id = '55555555-5555-4555-8555-555555555555';
    const parsed = consumer.parseKafkaMessages('attendance.events', [
      {
        headers: {
          id: Buffer.from(id),
          eventType: Buffer.from('AttendanceCheckedIn'),
        },
        value: Buffer.from(
          JSON.stringify({
            attemptId: 4278792,
            attemptQueueId: id,
            sessionId: 808,
            userId: 3,
            latitude: 10,
            longitude: 106,
            accuracy: 10,
            distanceToCenter: 0,
            deviceId: 'load-device-000001',
            isMockLocation: false,
            createdAt: '2026-12-27T14:31:35.469Z',
            result: 'APPROVED',
            attestation: {
              provider: 'PLAY_INTEGRITY',
              verdict: 'LOAD_TEST_VERIFIED',
            },
            record: {
              sessionId: 808,
              userId: 3,
              status: 'present',
              deviceId: 'load-device-000001',
              checkedInAt: '2026-12-27T14:31:35.468Z',
              latitude: 10,
              longitude: 106,
              accuracy: 10,
              distanceMeters: 0,
              updatedBy: 3,
            },
          }),
        ),
      } as never,
    ]);

    expect(parsed).toHaveLength(1);
    expect(parsed[0].payload.reasons).toEqual([]);
    expect(parsed[0].payload.attestation?.reasons).toEqual([]);
    expect(parsed[0].payload.record?.reasons).toEqual([]);
  });

  it('does not touch Redis when the PostgreSQL transaction fails', async () => {
    const prisma = {
      $transaction: jest.fn().mockRejectedValue(new Error('DB write failed')),
    };
    const recordsService = { syncCommittedCheckIn: jest.fn() };
    const consumer = new KafkaAttendanceConsumerService(
      prisma as never,
      recordsService as never,
    );

    await expect(
      consumer.processEvents([
        makeEvent('44444444-4444-4444-8444-444444444444'),
      ]),
    ).rejects.toThrow('DB write failed');
    expect(recordsService.syncCommittedCheckIn).not.toHaveBeenCalled();
  });

  it('chunks large evidence batches and extracts W3C traceparent fallback', async () => {
    const prevChunk = process.env.CDC_EVIDENCE_INSERT_CHUNK_SIZE;
    process.env.CDC_EVIDENCE_INSERT_CHUNK_SIZE = '200';
    try {
      const tx = {
        processedEvent: {
          findMany: jest.fn().mockResolvedValue([]),
          createMany: jest.fn().mockResolvedValue({ count: 250 }),
        },
        auditLog: { createMany: jest.fn().mockResolvedValue({ count: 0 }) },
        registeredDevice: { findMany: jest.fn().mockResolvedValue([]) },
        deviceIntegrityCheck: {
          createMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        attendanceHistoryEvent: {
          createMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
      };
      const prisma = {
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) =>
          callback(tx),
        ),
      };
      const recordsService = {
        syncCommittedCheckIn: jest.fn().mockResolvedValue(undefined),
      };
      const consumer = new KafkaAttendanceConsumerService(
        prisma as never,
        recordsService as never,
      );

      const events = Array.from({ length: 250 }, (_, i) =>
        makeEvent(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`),
      );
      const processed = await consumer.processEvents(events);
      expect(processed).toBe(250);
      expect(tx.auditLog.createMany).toHaveBeenCalledTimes(2);
      expect(tx.attendanceHistoryEvent.createMany).toHaveBeenCalledTimes(2);
      expect(tx.attendanceHistoryEvent.createMany.mock.calls[0][0].data).toHaveLength(400);
      expect(tx.attendanceHistoryEvent.createMany.mock.calls[1][0].data).toHaveLength(100);

      const traceId = '4bf92f3577b34da6a3ce929d0e0e4736';
      const parsed = consumer.parseKafkaMessages('attendance.events', [
        {
          headers: {
            id: Buffer.from('66666666-6666-4666-8666-666666666666'),
            traceparent: Buffer.from(`00-${traceId}-00f067aa0ba902b7-01`),
          },
          value: Buffer.from(
            JSON.stringify(
              makeEvent('66666666-6666-4666-8666-666666666666').payload,
            ),
          ),
        } as never,
      ]);
      expect(parsed[0].payload.metadata?.traceId).toBe(traceId);
    } finally {
      if (prevChunk === undefined) {
        delete process.env.CDC_EVIDENCE_INSERT_CHUNK_SIZE;
      } else {
        process.env.CDC_EVIDENCE_INSERT_CHUNK_SIZE = prevChunk;
      }
    }
  });
});
