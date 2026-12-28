import { AttendanceStatus } from '@gps-attendance/shared';

export interface AttendanceRecord {
  sessionId: number;
  userId: number;
  status: AttendanceStatus;
  deviceId: string | null; // null nếu absent, không có gì để lưu
  checkedInAt: Date | null; // null nếu absent
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  distanceMeters: number | null;
  updatedAt: Date;
  updateBy: number | null;
  reasons?: string[];
  reviewRequested?: boolean;
  note?: string;
}

export interface MarkPresentInput {
  sessionId: number;
  userId: number;
  checkedInAt: Date;
  latitude: number;
  longitude: number;
  accuracy: number;
  updateBy: number;
  deviceId?: string | null;
  distanceMeters?: number | null;
  validationStatus?: 'VALID' | 'REVIEW';
  reasons?: string[];
}

export interface DurableCheckInRecord {
  sessionId: number;
  userId: number;
  status: 'present' | 'absent';
  deviceId: string;
  checkedInAt: Date | null;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  distanceMeters: number | null;
  updatedBy: number | null;
  reasons: string[];
}
