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

export interface DeviceIntegrity {
  /** Play Integrity (Android) / App Attest (iOS) token */
  integrityToken: string | null;
  /**
   * Challenge lấy từ `POST /v0/attendance/challenge`, gắn vào bằng chứng
   * integrity. Server chỉ yêu cầu khi bật xác minh integrity.
   */
  nonce?: string | null;
}

export interface CheckInChallengeRequest {
  sessionId: number;
}

export interface CheckInChallengeResponse {
  nonce: string;
  /** Thời gian nonce còn hiệu lực, dùng một lần. */
  expiresInSec: number;
}

// -----------------------------------------------------------------------------
// Attendance Validation
// -----------------------------------------------------------------------------

export type AttendanceValidationStatus = 'VALID' | 'REVIEW' | 'REJECTED';

export type AttendanceValidationReason =
  // Giữ cho dữ liệu review cũ; server không còn sinh lý do này (đã bỏ chấm điểm).
  | 'LOW_CONFIDENCE_SCORE'
  | 'MOCK_LOCATION'
  | 'OUT_OF_RANGE'
  | 'INVALID_LOCATION_TIMESTAMP'
  // Độ chính xác GPS quá thấp hoặc vô lý (<= 0): chuyển organizer duyệt.
  | 'LOW_ACCURACY'
  // Thiết bị từng được tài khoản khác dùng để điểm danh: chuyển duyệt.
  | 'DEVICE_SHARED'
  // Thiết bị không cung cấp được bằng chứng integrity: chuyển duyệt.
  | 'INTEGRITY_UNAVAILABLE'
  // Bằng chứng integrity sai hoặc không khớp challenge: từ chối.
  | 'INTEGRITY_FAILED';

// -----------------------------------------------------------------------------
// Attendance Check-in
// -----------------------------------------------------------------------------

export type AttendanceCheckInReason =
  | AttendanceValidationReason
  | 'TOO_MANY_ATTEMPTS'
  | 'DUPLICATE_DEVICE'
  // Thiếu, hết hạn, đã dùng hoặc không thuộc user/phiên này.
  | 'INVALID_CHALLENGE';

export interface CheckInRequest {
  /** Phiên điểm danh */
  sessionId: number;

  location: Location;
  device: Device;
  integrity: DeviceIntegrity;
}

/**
 * Nội dung mà bằng chứng integrity phải gắn vào: dữ liệu điểm danh và nonce
 * server cấp. Client và server cùng băm chuỗi serialize này làm `requestHash`.
 */
export type CheckInIntegrityInput = Pick<
  CheckInRequest,
  'sessionId' | 'location' | 'device'
> & { nonce: string | null };

export function serializeCheckInIntegrityInput(
  input: CheckInIntegrityInput,
): string {
  return JSON.stringify({
    version: 2,
    nonce: input.nonce,
    sessionId: input.sessionId,
    location: {
      latitude: input.location.latitude,
      longitude: input.location.longitude,
      accuracy: input.location.accuracy,
      timestamp: input.location.timestamp,
      isMockLocation: input.location.isMockLocation,
    },
    device: {
      deviceId: input.device.deviceId,
      platform: input.device.platform,
      model: input.device.model,
    },
  });
}

export type CheckInResponse =
  | {
      status: 'VALID';
    }
  | {
      status: 'REVIEW' | 'REJECTED';
      reasons: [AttendanceCheckInReason, ...AttendanceCheckInReason[]];
    };
