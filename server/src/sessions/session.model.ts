import { SessionStatus } from '@gps-attendance/shared';

export interface AttendanceSession {
  rosterUserIds?: number[] | null;
  seriesId?: string;
  id: number;
  title: string;
  latitude: number;
  longitude: number;
  radius: number; // đơn vị: mét
  openAt: Date;
  closeAt: Date;
  status: SessionStatus;
  createdBy: number; // user.id
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateSessionRecord {
  externalId?: string;
  integrationDigest?: string;
  createUnits?: number[];
  seriesId?: string;
  title: string;
  latitude: number;
  longitude: number;
  radius: number;
  openAt: Date;
  closeAt: Date;
  createdBy: number;
}

export type UpdateSessionRecord = Partial<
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
