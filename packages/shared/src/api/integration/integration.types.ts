export interface IntegrationUnitInput {
  externalCode: string;
  name: string;
  parentCode?: string | null;
  level: 1 | 2 | 3;
}

export interface IntegrationUserInput {
  code: string;
  fullname: string;
  role: 'participant' | 'organizer';
  unitCode: string;
}

export interface IntegrationSyncFailure {
  key: string;
  code: string;
  message: string;
}

export interface IntegrationSyncResult {
  created: number;
  updated: number;
  unchanged: number;
  failed: IntegrationSyncFailure[];
}

export interface CreateIntegrationSessionRequest {
  externalId: string;
  lecturerCode: string;
  title: string;
  latitude: number;
  longitude: number;
  radius: number;
  openAt: string;
  closeAt: string;
  studentCodes: string[];
}

export interface IntegrationSessionResponse {
  externalId: string;
  title: string;
  status: 'pending' | 'open' | 'closed' | 'cancelled';
  openAt: string;
  closeAt: string;
  finalized: boolean;
  participantCount: number;
}

export interface IntegrationAttendanceRecordResponse {
  code: string;
  fullname: string;
  status: 'absent' | 'present' | 'late' | 'excused';
  checkedInAt: string | null;
}

export interface IntegrationSessionFinalizedEvent {
  eventId: string;
  type: 'session.finalized';
  occurredAt: string;
  data: {
    externalId: string;
    records: IntegrationAttendanceRecordResponse[];
  };
}
