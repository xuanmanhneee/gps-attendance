import { AttendanceRecord, MarkPresentInput } from './attendance-record.model';

export type MarkPresentResult =
  | 'present'
  | 'review'
  | 'already-present'
  | 'locked'
  | 'device-used'
  | 'record-missing'
  | 'session-flushing';

export type RequestReviewResult =
  | 'requested'
  | 'record-missing'
  | 'locked'
  | 'not-eligible'
  | 'session-flushing';

export type ResolveReviewResult =
  | {
      status: 'resolved';
      record: AttendanceRecord;
      previousStatus: AttendanceRecord['status'];
    }
  | {
      status:
        'record-missing' | 'locked' | 'not-requested' | 'session-flushing';
    };

export type OverrideAttendanceStatusResult =
  | {
      status: 'updated';
      previousStatus: AttendanceRecord['status'];
      record: AttendanceRecord;
    }
  | { status: 'record-missing' | 'session-flushing' };

export interface IAttendanceRecordBuffer {
  getRecord(
    sessionId: number,
    userId: number,
  ): Promise<AttendanceRecord | null>;
  getVersion(sessionId: number): Promise<number>;
  findByUser(userId: number): Promise<AttendanceRecord[]>;
  findBySession(sessionId: number): Promise<AttendanceRecord[]>;
  upsertRecord(record: Omit<AttendanceRecord, 'updatedAt'>): Promise<void>;
  // Chỉ tạo record còn thiếu; retry khởi tạo roster không ghi đè check-in.
  insertRecordIfAbsent(
    record: Omit<AttendanceRecord, 'updatedAt'>,
  ): Promise<void>;
  // Khởi tạo roster theo lô; HSETNX giữ nguyên record đã điểm danh khi retry.
  insertRecordsIfAbsent(
    records: Omit<AttendanceRecord, 'updatedAt'>[],
  ): Promise<void>;
  // Ghi present và giữ device trong một thao tác nguyên tử. Service kiểm tra
  // thời gian, vị trí và quyền trước khi gọi; buffer chỉ bảo đảm trạng thái ghi.
  tryMarkPresentAndClaimDevice(
    input: MarkPresentInput,
    deviceId: string,
    deviceTtlSeconds: number,
  ): Promise<MarkPresentResult>;
  requestReview(
    sessionId: number,
    userId: number,
    note?: string,
  ): Promise<RequestReviewResult>;
  resolveReview(
    sessionId: number,
    userId: number,
    decision: 'approve' | 'reject',
    resolverId: number,
  ): Promise<ResolveReviewResult>;
  overrideStatus(
    sessionId: number,
    userId: number,
    status: AttendanceRecord['status'],
    actorId: number,
  ): Promise<OverrideAttendanceStatusResult>;
  // Đóng quyền ghi và lấy snapshot trong cùng một thao tác nguyên tử.
  beginSessionFlush(sessionId: number): Promise<AttendanceRecord[]>;
  // Chỉ xoá buffer sau khi snapshot đã được lưu bền vững.
  completeSessionFlush(sessionId: number): Promise<void>;
  clearSession(sessionId: number): Promise<void>;
}
