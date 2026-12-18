export type DeviceBindingRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface DeviceBindingRequestPayload {
  deviceId: string;
  platform: 'android' | 'ios' | 'web';
  model?: string;
  reason: string;
}

export interface DeviceBindingRequestResponse {
  id: number;
  deviceId: string;
  platform: string;
  model: string | null;
  reason: string;
  status: DeviceBindingRequestStatus;
  requestedAt: string;
  reviewedAt: string | null;
  reviewerNote: string | null;
}

export interface AdminDeviceBindingRequestResponse extends DeviceBindingRequestResponse {
  userId: number;
  userCode: string;
  userFullname: string;
  userEmail: string | null;
}
