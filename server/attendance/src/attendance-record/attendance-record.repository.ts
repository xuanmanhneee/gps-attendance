import {
  AttendanceHistoryEventDto,
  AttendanceHistoryEventType,
  AttendanceStatus,
  StudentAttendanceHistoryItemDto,
} from '@gps-attendance/shared';
import { AttendanceRecord } from './attendance-record.model';

export interface CreateAttendanceHistoryEventInput {
  sessionId: number;
  userId: number;
  actorId?: number | null;
  attemptId?: number | null;
  eventType: AttendanceHistoryEventType;
  status?: AttendanceStatus | null;
  attemptResult?: 'APPROVED' | 'REVIEW' | 'REJECTED' | null;
  reasons?: string[];
  reviewReason?: string | null;
  note?: string | null;
}

export interface AttendanceStatusOverrideInput {
  sessionId: number;
  userId: number;
  status: AttendanceRecord['status'];
  actorId: number;
  reason: string;
}

export interface BufferedAttendanceStatusOverrideInput extends AttendanceStatusOverrideInput {
  previousStatus: AttendanceRecord['status'];
}

export interface IAttendanceRecordRepository {
  getRecord(
    sessionId: number,
    userId: number,
  ): Promise<AttendanceRecord | null>;
  findByUser(userId: number): Promise<AttendanceRecord[]>;
  findBySession(sessionId: number): Promise<AttendanceRecord[]>;
  findDetailedHistoryByUser(
    userId: number,
  ): Promise<StudentAttendanceHistoryItemDto[]>;
  createHistoryEvent(event: CreateAttendanceHistoryEventInput): Promise<void>;
  findHistoryEventsByUser(userId: number): Promise<AttendanceHistoryEventDto[]>;
  findById(id: number): Promise<StudentAttendanceHistoryItemDto | null>;
  upsertRecord(record: Omit<AttendanceRecord, 'updatedAt'>): Promise<void>;
  upsertRecords(records: Omit<AttendanceRecord, 'updatedAt'>[]): Promise<void>;
  upsertRecordsAndFinalize(
    sessionId: number,
    records: Omit<AttendanceRecord, 'updatedAt'>[],
  ): Promise<void>;
  overridePersistedStatus(
    input: AttendanceStatusOverrideInput,
  ): Promise<AttendanceRecord | null>;
  recordBufferedStatusOverride(
    input: BufferedAttendanceStatusOverrideInput,
  ): Promise<void>;
}

// Alias tương thích ngược
export type IAttendanceRecordStore = IAttendanceRecordRepository;
