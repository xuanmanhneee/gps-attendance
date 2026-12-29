import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type {
  AttendanceAttemptResult,
  AttendanceHistoryEventType,
  Prisma,
} from '@prisma/client';
import { AttendanceEventTopic } from '@gps-attendance/shared';
import { Kafka, type Consumer, type KafkaMessage } from 'kafkajs';
import { shouldRunBackgroundWorkers } from '../../../app-role';
import { PrismaService } from '../../../common/database/prisma.service';
import { AttendanceRecordsService } from '../../../attendance-record/attendance-records.service';
import type { DurableCheckInRecord } from '../../../attendance-record/attendance-record.model';

export const KAFKA_CONSUMER_GROUP_DEFAULT = 'attendance-evidence-consumer';
export const DEFAULT_CDC_INSERT_CHUNK_SIZE = 200;
export const DEFAULT_CDC_SLOW_BATCH_MS = 500;

export function getCdcInsertChunkSize(): number {
  const raw = Number(process.env.CDC_EVIDENCE_INSERT_CHUNK_SIZE);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_CDC_INSERT_CHUNK_SIZE;
  return Math.max(10, Math.min(500, Math.floor(raw)));
}

function getCdcSlowBatchMs(): number {
  const raw = Number(process.env.CDC_CONSUMER_SLOW_BATCH_MS);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_CDC_SLOW_BATCH_MS;
  return Math.floor(raw);
}

function chunkArray<T>(items: T[], size: number): T[][] {
  if (items.length <= size) return [items];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function extractTraceIdFromHeaders(
  headers?: KafkaMessage['headers'],
): string | null {
  const rawTraceId = headers?.traceId ?? headers?.['x-trace-id'];
  if (rawTraceId !== undefined) {
    const value = rawTraceId.toString('utf8').trim();
    if (value) return value;
  }
  const rawTraceparent = headers?.traceparent;
  if (rawTraceparent !== undefined) {
    // Định dạng W3C traceparent: version-traceId(32 hex)-spanId(16 hex)-flags
    const parts = rawTraceparent.toString('utf8').trim().split('-');
    if (parts.length === 4 && /^[0-9a-f]{32}$/i.test(parts[1])) {
      return parts[1];
    }
  }
  return null;
}

export function isCdcOutboxEnabled(): boolean {
  return process.env.CDC_OUTBOX_ENABLED?.trim().toLowerCase() === 'true';
}

export interface CdcCheckInEventPayload {
  attemptId: number;
  attemptQueueId: string;
  sessionId: number;
  userId: number;
  latitude: number;
  longitude: number;
  accuracy: number;
  distanceToCenter: number;
  deviceId: string;
  isMockLocation: boolean;
  createdAt: string;
  result: AttendanceAttemptResult;
  reasons: string[];
  metadata?: Record<string, unknown> | null;
  attestation?: {
    provider: 'PLAY_INTEGRITY' | 'APP_ATTEST';
    verdict: string;
    reasons: string[];
  } | null;
  record?: {
    sessionId: number;
    userId: number;
    status: 'present' | 'absent';
    deviceId: string;
    checkedInAt: string | null;
    latitude: number | null;
    longitude: number | null;
    accuracy: number | null;
    distanceMeters: number | null;
    updatedBy: number | null;
    reasons: string[];
  } | null;
}

export interface ParsedCdcMessage {
  eventId: string;
  eventType: string;
  topic: string;
  payload: CdcCheckInEventPayload;
}

@Injectable()
export class KafkaAttendanceConsumerService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(KafkaAttendanceConsumerService.name);
  private readonly consumerGroup =
    process.env.KAFKA_CONSUMER_GROUP?.trim() || KAFKA_CONSUMER_GROUP_DEFAULT;
  private consumer: Consumer | null = null;
  private started = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly attendanceRecordsService: AttendanceRecordsService,
  ) {}

  onModuleInit(): void {
    if (!shouldRunBackgroundWorkers() || !isCdcOutboxEnabled()) return;
    const brokers = (process.env.KAFKA_BROKERS ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    if (brokers.length === 0) {
      this.logger.warn(
        'CDC_OUTBOX_ENABLED=true nhưng chưa cấu hình KAFKA_BROKERS; consumer không khởi động',
      );
      return;
    }

    void this.startConsumer(brokers).catch((error) => {
      this.logger.error(
        `Unable to start Kafka CDC consumer: ${(error as Error).message}`,
        (error as Error).stack,
      );
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.consumer || !this.started) return;
    try {
      await this.consumer.disconnect();
    } catch (error) {
      this.logger.warn(
        `Error disconnecting Kafka CDC consumer: ${(error as Error).message}`,
      );
    } finally {
      this.started = false;
    }
  }

  private async startConsumer(brokers: string[]): Promise<void> {
    const kafka = new Kafka({
      clientId: process.env.KAFKA_CLIENT_ID?.trim() || 'gps-attendance-worker',
      brokers,
    });
    this.consumer = kafka.consumer({ groupId: this.consumerGroup });
    await this.consumer.connect();
    await this.consumer.subscribe({
      topic: AttendanceEventTopic.EVENTS,
      fromBeginning: true,
    });
    this.started = true;

    await this.consumer.run({
      autoCommit: false,
      eachBatchAutoResolve: false,
      eachBatch: async ({
        batch,
        resolveOffset,
        heartbeat,
        commitOffsetsIfNecessary,
        isRunning,
        isStale,
      }) => {
        if (!isRunning() || isStale() || batch.messages.length === 0) return;
        const parsed = this.parseKafkaMessages(batch.topic, batch.messages);
        if (parsed.length > 0) {
          await this.processEvents(parsed);
        }
        const lastOffset = batch.messages[batch.messages.length - 1].offset;
        resolveOffset(lastOffset);
        // Với autoCommit=false và không đặt autoCommitInterval/Threshold,
        // gọi commitOffsetsIfNecessary() không đối số sẽ là no-op trong kafkajs.
        await commitOffsetsIfNecessary({
          topics: [
            {
              topic: batch.topic,
              partitions: [
                {
                  partition: batch.partition,
                  offset: (BigInt(lastOffset) + 1n).toString(),
                },
              ],
            },
          ],
        });
        await heartbeat();
      },
    });
    this.logger.log(
      `Kafka CDC consumer listening on ${AttendanceEventTopic.EVENTS} (group=${this.consumerGroup})`,
    );
  }

  parseKafkaMessages(
    topic: string,
    messages: KafkaMessage[],
  ): ParsedCdcMessage[] {
    const parsed: ParsedCdcMessage[] = [];
    for (const message of messages) {
      if (!message.value) continue;
      let raw: unknown;
      try {
        raw = JSON.parse(message.value.toString('utf8'));
      } catch {
        this.logger.warn(`Skipping non-JSON Kafka message on ${topic}`);
        continue;
      }
      // Hỗ trợ cả JSON phẳng (schemas.enable=false) lẫn envelope Debezium { schema, payload }.
      const body =
        typeof raw === 'object' &&
        raw !== null &&
        'payload' in raw &&
        'schema' in raw
          ? (raw as { payload: unknown }).payload
          : raw;
      if (
        typeof body !== 'object' ||
        body === null ||
        typeof (body as Record<string, unknown>).attemptQueueId !== 'string' ||
        typeof (body as Record<string, unknown>).sessionId !== 'number' ||
        typeof (body as Record<string, unknown>).userId !== 'number'
      ) {
        continue;
      }
      const headerId = message.headers?.id;
      const headerEventType = message.headers?.eventType;
      const headerTraceId = extractTraceIdFromHeaders(message.headers);
      const rawPayload = body as Partial<CdcCheckInEventPayload> &
        Pick<
          CdcCheckInEventPayload,
          'attemptId' | 'attemptQueueId' | 'sessionId' | 'userId' | 'result'
        >;
      const normalizedMetadata: Record<string, unknown> | null =
        rawPayload.metadata || headerTraceId
          ? {
              ...(rawPayload.metadata ?? {}),
              ...(rawPayload.metadata?.traceId || !headerTraceId
                ? {}
                : { traceId: headerTraceId }),
            }
          : null;
      // Debezium EventRouter (expand.json.payload=true) có thể lược bỏ mảng rỗng [] và trường null.
      const payload: CdcCheckInEventPayload = {
        attemptId: rawPayload.attemptId,
        attemptQueueId: rawPayload.attemptQueueId,
        sessionId: rawPayload.sessionId,
        userId: rawPayload.userId,
        latitude: rawPayload.latitude ?? 0,
        longitude: rawPayload.longitude ?? 0,
        accuracy: rawPayload.accuracy ?? 0,
        distanceToCenter: rawPayload.distanceToCenter ?? 0,
        deviceId: rawPayload.deviceId ?? '',
        isMockLocation: Boolean(rawPayload.isMockLocation),
        createdAt: rawPayload.createdAt ?? new Date().toISOString(),
        result: rawPayload.result,
        reasons: Array.isArray(rawPayload.reasons) ? rawPayload.reasons : [],
        metadata: normalizedMetadata,
        attestation: rawPayload.attestation
          ? {
              provider: rawPayload.attestation.provider,
              verdict: rawPayload.attestation.verdict,
              reasons: Array.isArray(rawPayload.attestation.reasons)
                ? rawPayload.attestation.reasons
                : [],
            }
          : null,
        record: rawPayload.record
          ? {
              sessionId: rawPayload.record.sessionId ?? rawPayload.sessionId,
              userId: rawPayload.record.userId ?? rawPayload.userId,
              status: rawPayload.record.status ?? 'present',
              deviceId: rawPayload.record.deviceId ?? rawPayload.deviceId ?? '',
              checkedInAt: rawPayload.record.checkedInAt ?? null,
              latitude: rawPayload.record.latitude ?? null,
              longitude: rawPayload.record.longitude ?? null,
              accuracy: rawPayload.record.accuracy ?? null,
              distanceMeters: rawPayload.record.distanceMeters ?? null,
              updatedBy: rawPayload.record.updatedBy ?? null,
              reasons: Array.isArray(rawPayload.record.reasons)
                ? rawPayload.record.reasons
                : [],
            }
          : null,
      };
      parsed.push({
        eventId:
          headerId !== undefined
            ? headerId.toString('utf8')
            : payload.attemptQueueId,
        eventType:
          headerEventType !== undefined
            ? headerEventType.toString('utf8')
            : 'AttendanceCheckedIn',
        topic,
        payload,
      });
    }
    return parsed;
  }

  /**
   * Ghi nghiệp vụ + processed_events trong cùng 1 transaction PostgreSQL
   * theo thứ tự ít rủi ro nhất: audit_logs -> device_integrity_checks -> attendance_history_events.
   * Chỉ commit Kafka offset sau khi hàm này resolve thành công.
   */
  async processEvents(events: ParsedCdcMessage[]): Promise<number> {
    if (events.length === 0) return 0;

    // Loại bỏ trùng lặp ngay trong cùng 1 batch trước khi mở transaction.
    const uniqueById = new Map<string, ParsedCdcMessage>();
    for (const event of events) {
      if (!uniqueById.has(event.eventId)) {
        uniqueById.set(event.eventId, event);
      }
    }
    const candidates = [...uniqueById.values()];

    const startedAt = Date.now();
    const insertChunkSize = getCdcInsertChunkSize();
    const newlyProcessed = await this.prisma.$transaction(async (tx) => {
      const existingRows = await tx.processedEvent.findMany({
        where: {
          consumerGroup: this.consumerGroup,
          eventId: { in: candidates.map((event) => event.eventId) },
        },
        select: { eventId: true },
      });
      const existingIds = new Set(existingRows.map((row) => row.eventId));
      const fresh = candidates.filter(
        (event) => !existingIds.has(event.eventId),
      );
      if (fresh.length === 0) return [] as ParsedCdcMessage[];

      const claimed = await tx.processedEvent.createMany({
        data: fresh.map((event) => ({
          eventId: event.eventId,
          consumerGroup: this.consumerGroup,
          topic: event.topic,
          eventType: event.eventType,
        })),
        skipDuplicates: true,
      });
      if (claimed.count === 0) return [] as ParsedCdcMessage[];

      // Chia lô INSERT có giới hạn để tránh spike statement > 1,5s khi Kafka giao batch lớn sau rebalance/burst.
      const eventChunks = chunkArray(fresh, insertChunkSize);

      // 1. audit_logs
      for (const chunk of eventChunks) {
        await tx.auditLog.createMany({
          data: chunk.flatMap(({ payload }) => {
            const common = {
              actorUserId: payload.userId,
              entityType: 'attendance_check_in',
              entityId: String(payload.sessionId),
            };
            const resultAction =
              payload.result === 'REJECTED'
                ? 'CHECK_IN_REJECTED'
                : 'CHECK_IN_RESULT';
            return [
              {
                ...common,
                sourceKey: `${payload.attemptQueueId}:requested`,
                action: 'CHECK_IN_REQUESTED',
                metadata: {
                  latitude: payload.latitude,
                  longitude: payload.longitude,
                  accuracy: payload.accuracy,
                  deviceId: payload.deviceId,
                  ...(payload.metadata ? { metadata: payload.metadata } : {}),
                } as Prisma.InputJsonValue,
              },
              {
                ...common,
                sourceKey: `${payload.attemptQueueId}:outcome`,
                action: resultAction,
                metadata: {
                  status: payload.result,
                  reasons: payload.reasons,
                  distanceMeters: payload.distanceToCenter,
                  ...(payload.metadata ? { metadata: payload.metadata } : {}),
                } as Prisma.InputJsonValue,
              },
            ];
          }),
          skipDuplicates: true,
        });
      }

      // 2. device_integrity_checks
      const withAttestation = fresh.filter(({ payload }) =>
        Boolean(payload.attestation),
      );
      if (withAttestation.length > 0) {
        for (const chunk of chunkArray(withAttestation, insertChunkSize)) {
          const devices = await tx.registeredDevice.findMany({
            where: {
              isActive: true,
              OR: chunk.map(({ payload }) => ({
                userId: payload.userId,
                deviceId: payload.deviceId,
              })),
            },
            select: { id: true, userId: true, deviceId: true },
          });
          const deviceIdMap = new Map(
            devices.map((device) => [
              `${device.userId}:${device.deviceId}`,
              device.id,
            ]),
          );
          await tx.deviceIntegrityCheck.createMany({
            data: chunk.map(({ payload }) => ({
              sourceKey: `${payload.attemptQueueId}:integrity`,
              userId: payload.userId,
              registeredDeviceId:
                deviceIdMap.get(`${payload.userId}:${payload.deviceId}`) ?? null,
              sessionId: payload.sessionId,
              provider: payload.attestation!.provider,
              verdict: payload.attestation!.verdict,
              reasons:
                Array.isArray(payload.attestation!.reasons) &&
                payload.attestation!.reasons.length > 0
                  ? payload.attestation!.reasons
                  : ['ATTESTATION_OK'],
            })),
            skipDuplicates: true,
          });
        }
      }

      // 3. attendance_history_events
      for (const chunk of eventChunks) {
        await tx.attendanceHistoryEvent.createMany({
          data: chunk.flatMap(({ payload }) => {
            const reasons = Array.isArray(payload.reasons)
              ? payload.reasons
              : [];
            const status =
              payload.result === 'APPROVED' || payload.result === 'REVIEW'
                ? 'present'
                : null;
            const semanticEvent: AttendanceHistoryEventType =
              payload.result === 'APPROVED'
                ? 'GPS_VALIDATED'
                : payload.result === 'REVIEW'
                  ? 'GPS_REVIEW'
                  : reasons.includes('DUPLICATE_DEVICE') ||
                      reasons.includes('DEVICE_BLOCKED') ||
                      reasons.includes('DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT') ||
                      reasons.includes('ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN')
                    ? 'DEVICE_REJECTED'
                    : reasons.includes('TOO_MANY_ATTEMPTS')
                      ? 'ATTEMPT_REJECTED'
                      : 'GPS_REJECTED';
            return [
              {
                sourceKey: `${payload.attemptQueueId}:attempt`,
                sessionId: payload.sessionId,
                userId: payload.userId,
                actorId: payload.userId,
                attemptId: payload.attemptId,
                eventType: 'CHECK_IN_ATTEMPT' as const,
                status,
                attemptResult: payload.result,
                reasons,
              },
              {
                sourceKey: `${payload.attemptQueueId}:result`,
                sessionId: payload.sessionId,
                userId: payload.userId,
                actorId: payload.userId,
                attemptId: payload.attemptId,
                eventType: semanticEvent,
                status,
                attemptResult: payload.result,
                reasons,
              },
            ];
          }),
          skipDuplicates: true,
        });
      }

      return fresh;
    });

    const txDurationMs = Date.now() - startedAt;
    if (newlyProcessed.length > 0 && txDurationMs >= getCdcSlowBatchMs()) {
      const sampleTraceIds = newlyProcessed
        .slice(0, 3)
        .map((item) =>
          typeof item.payload.metadata?.traceId === 'string'
            ? item.payload.metadata.traceId
            : 'n/a',
        );
      this.logger.warn(
        `Slow CDC evidence batch: events=${newlyProcessed.length} chunkSize=${insertChunkSize} durationMs=${txDurationMs} sampleTraceIds=${sampleTraceIds.join(',')}`,
      );
    }

    // Đồng bộ Redis live buffer sau khi transaction PostgreSQL đã commit.
    await Promise.allSettled(
      newlyProcessed.map(async ({ payload }) => {
        if (!payload.record) return;
        const record: DurableCheckInRecord = {
          ...payload.record,
          checkedInAt: payload.record.checkedInAt
            ? new Date(payload.record.checkedInAt)
            : null,
        };
        try {
          await this.attendanceRecordsService.syncCommittedCheckIn(record);
        } catch (error) {
          const traceId =
            typeof payload.metadata?.traceId === 'string'
              ? payload.metadata.traceId
              : 'n/a';
          this.logger.warn(
            `CDC consumer committed ${payload.attemptQueueId} (traceId=${traceId}) but Redis buffer sync failed: ${(error as Error).message}`,
          );
        }
      }),
    );

    return newlyProcessed.length;
  }
}
