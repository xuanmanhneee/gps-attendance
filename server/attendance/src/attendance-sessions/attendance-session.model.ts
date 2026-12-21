import { SessionStatus } from '@gps-attendance/shared';
import type { UserFilterCriteria } from '@gps-attendance/shared';
import type { BleVerificationMode } from '@gps-attendance/shared';

export interface AttendanceSession {
  id: number;
  title: string;
  participantCriteria?: UserFilterCriteria | null;
  integrationClientId?: number | null;
  externalId?: string | null;
  finalizedAt?: Date | null;
  latitude: number;
  longitude: number;
  radius: number; // đơn vị: mét
  gpsAccuracyThreshold?: number | null;
  lecturerValidationRadius?: number | null;
  buildingId?: number | null;
  roomId?: number | null;
  timetableSlotId?: number | null;
  courseSectionId?: number | null;
  locationSource?: 'MANUAL' | 'BUILDING_REGISTRY';
  bleVerificationMode?: BleVerificationMode;
  bleRssiThreshold?: number;
  geofence?: {
    latitude: number;
    longitude: number;
    radius: number;
    gpsAccuracyThreshold: number | null;
    buildingId: number | null;
    calibrated: boolean;
  };
  dualAnchorEnabled?: boolean;
  building?: { id: number; code: string; name: string } | null;
  room?: { id: number; code: string; name: string; floor: string | null } | null;
  courseSection?: {
    id: number;
    code: string;
    course: { code: string; name: string };
    lecturer?: { id: number; fullname: string } | null;
  } | null;
  openAt: Date;
  closeAt: Date;
  status: SessionStatus;
  createdBy: number; // user.id
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateAttendanceSessionRecord {
  title: string;
  participantCriteria?: UserFilterCriteria | null;
  latitude: number;
  longitude: number;
  radius: number;
  gpsAccuracyThreshold?: number | null;
  lecturerValidationRadius?: number | null;
  buildingId?: number | null;
  roomId?: number | null;
  timetableSlotId?: number | null;
  courseSectionId?: number | null;
  locationSource?: 'MANUAL' | 'BUILDING_REGISTRY';
  bleVerificationMode?: BleVerificationMode;
  bleRssiThreshold?: number;
  openAt: Date;
  closeAt: Date;
  createdBy: number;
  integrationClientId?: number | null;
  externalId?: string | null;
}

export interface CreateIntegrationAttendanceSessionInput {
  integrationClientId: number;
  externalId: string;
  title: string;
  latitude: number;
  longitude: number;
  radius: number;
  openAt: Date;
  closeAt: Date;
  createdBy: number;
  userIds: number[];
}

export type UpdateAttendanceSessionRecord = Partial<
  Pick<
    AttendanceSession,
    | 'title'
    | 'latitude'
    | 'longitude'
    | 'radius'
    | 'openAt'
    | 'closeAt'
    | 'status'
  >
>;
