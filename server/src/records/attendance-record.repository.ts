import { AttendanceRecord, Correction } from './attendance-record.model';

export interface IAttendanceRecordRepository {
  getRecord(
    sessionId: number,
    userId: number,
  ): Promise<AttendanceRecord | null>;
  findByUser(userId: number): Promise<AttendanceRecord[]>;
  findBySession(sessionId: number): Promise<AttendanceRecord[]>;
  correct(change: Correction): Promise<boolean>;
  saveReviews(records: AttendanceRecord[]): Promise<void>;
  saveRoster(sessionId: number, userIds: number[]): Promise<void>;
  bulkUpsert(
    records: AttendanceRecord[],
    sessionId: number,
  ): Promise<'persisted' | 'cancelled'>;
}
