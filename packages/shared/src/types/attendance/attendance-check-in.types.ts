// -----------------------------------------------------------------------------
// Location
// -----------------------------------------------------------------------------

export interface Location {
  /** Vĩ độ (decimal degrees) */
  latitude: number;

  /** Kinh độ (decimal degrees) */
  longitude: number;

  /** Độ chính xác GPS, đơn vị mét */
  accuracy: number;

  /** Thời điểm lấy vị trí, epoch milliseconds */
  timestamp: number;

  /** Vị trí có được đánh dấu là mock bởi hệ điều hành */
  isMockLocation: boolean;
}

// -----------------------------------------------------------------------------
// Device
// -----------------------------------------------------------------------------

export interface Device {
  /** Installation ID do app tự sinh và lưu trên thiết bị */
  deviceId: string;

  /** Nền tảng thiết bị */
  platform: 'android' | 'ios';

  /** Tên model thiết bị */
  model: string;
}

// -----------------------------------------------------------------------------
// Device Integrity
// -----------------------------------------------------------------------------

export const EXPO_GO_DEMO_ATTESTATION_TOKEN =
  'gps-attendance-expo-go-demo-attestation';

export interface DeviceIntegrity {
  /** Play Integrity (Android) / App Attest (iOS) token */
  integrityToken: string | null;
  /** Nonce issued by the server and bound into the platform attestation token. */
  nonce?: string | null;
  appAttestKeyId?: string | null;
  appAttestObject?: string | null;
  appAttestAssertion?: string | null;
}

export interface DeviceAttestationChallengeRequest {
  sessionId: number;
  deviceId: string;
}

export interface AppAttestRegistrationRequest {
  sessionId: number;
  deviceId: string;
  model: string;
  keyId: string;
  attestationObject: string;
  nonce: string;
}

export interface AppAttestRegistrationResponse {
  keyId: string;
  verdict: 'APP_ATTEST_REGISTERED';
}

export interface DeviceAttestationChallengeResponse {
  nonce: string;
  expiresAt: string;
}

// -----------------------------------------------------------------------------
// Attendance Validation
// -----------------------------------------------------------------------------

export type AttendanceValidationStatus = 'VALID' | 'REVIEW' | 'REJECTED';

export type AttendanceValidationReason =
  | 'LOW_CONFIDENCE_SCORE'
  | 'MOCK_LOCATION'
  | 'OUT_OF_RANGE'
  | 'LOW_LOCATION_ACCURACY'
  | 'UNCERTAIN_BOUNDARY'
  | 'NEAR_LECTURER'
  | 'FAR_FROM_LECTURER'
  | 'NO_LECTURER_LOCATION'
  | 'INVALID_LOCATION_TIMESTAMP'
  | 'INDOOR_QR_VERIFIED';

// -----------------------------------------------------------------------------
// Attendance Check-in
// -----------------------------------------------------------------------------

export type AttendanceCheckInReason =
  | AttendanceValidationReason
  | 'BLE_REQUIRED'
  | 'BLE_NOT_DETECTED'
  | 'BLE_UNAVAILABLE'
  | 'BLE_INVALID_TOKEN'
  | 'BLE_WRONG_FLOOR'
  | 'BLE_WEAK_SIGNAL'
  | 'BLE_SESSION_MISMATCH'
  | 'BLE_VERIFIED'
  | 'TOO_MANY_ATTEMPTS'
  | 'DUPLICATE_DEVICE'
  | 'DEVICE_UNVERIFIED'
  | 'DEVICE_BLOCKED'
  | 'DEVICE_ASSIGNED_TO_ANOTHER_ACCOUNT'
  | 'ACCOUNT_DEVICE_CHANGE_REQUIRES_ADMIN'
  | 'DEVICE_ATTESTATION_FAILED'
  | 'DEVICE_ATTESTATION_WAIVED_BY_ADMIN'
  | 'EXPO_GO_DEMO_ATTESTATION_BYPASSED'
  | 'DEVICE_ATTESTATION_UNSUPPORTED'
  | 'IMPOSSIBLE_TRAVEL';

export interface CheckInRequest {
  /** Phiên điểm danh */
  sessionId: number;

  /** Token QR động được quét tại lớp học (tùy chọn). */
  qrToken?: string;
  bleEvidence?: BleEvidence;
  location: Location;
  device: Device;
  integrity: DeviceIntegrity;
}

export interface BleEvidence {
  bluetoothEnabled: boolean;
  detected: boolean;
  sessionShortId?: string;
  floor?: number;
  /** RSSI trung bình của các mẫu beacon trong cửa sổ quét. */
  rssi?: number;
  rollingToken?: string;
  scanDurationMs?: number;
  advertisementType?: 'ANDROID_SERVICE_DATA' | 'IOS_ROTATING_UUID';
}

export interface AttendanceReviewRequest {
  sessionId: number;
  note?: string;
}

export interface ResolveAttendanceReviewRequest {
  decision: 'approve' | 'reject';
  reason?: string;
}

export type CheckInResponse =
  | {
      status: 'VALID';
    }
  | {
      status: 'REVIEW' | 'REJECTED';
      reasons: [AttendanceCheckInReason, ...AttendanceCheckInReason[]];
    };

export type LocationPayload = Location;
export type DevicePayload = Device;
export type DeviceIntegrityPayload = DeviceIntegrity;
export type AttendanceCheckInResult = CheckInResponse;
export type CheckInRequestPayload = CheckInRequest;
export type CheckInResponsePayload = CheckInResponse;
