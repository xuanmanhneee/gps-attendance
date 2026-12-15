// attendance-session.types.ts
import type { UserFilterCriteria, UserResponse } from '../users';
import type {
  AttendanceParticipantResponse,
  AttendanceStatus,
} from './attendance-record.types';

export type SessionStatus = 'pending' | 'open' | 'closed' | 'cancelled';

export interface AttendanceSessionResponse {
  id: number;
  title: string;
  latitude: number;
  longitude: number;
  radius: number; // mét
  openAt: string;
  closeAt: string;
  status: SessionStatus;
}

export interface AttendanceSessionDetailResponse extends AttendanceSessionResponse {
  participants: AttendanceParticipantResponse[];
  /** Danh sách tạm từ criteria; null sau khi roster đã khởi tạo. */
  plannedParticipants: UserResponse[] | null;
}

/**
 * Phiên nhìn từ phía participant. Cố ý KHÔNG có tọa độ và bán kính: server tự
 * quyết định hợp lệ, còn trả vị trí phiên cho client thì ai cũng gửi được
 * check-in giả đúng tọa độ mà không cần giả GPS.
 */
export interface MyAttendanceSessionResponse
  extends Omit<AttendanceSessionResponse, 'latitude' | 'longitude' | 'radius'> {
  myAttendance: {
    status: AttendanceStatus;
    /** Khi vẫn vắng, phân biệt yêu cầu đang chờ với kết quả đã chốt. */
    reviewState?: 'pending' | 'locked';
    checkedInAt: string | null; // null nếu absent
  };
}

export interface CreateAttendanceSessionRequest {
  title: string;

  latitude: number;
  longitude: number;
  radius: number;

  openAt: string;
  closeAt: string;

  participantCriteria: UserFilterCriteria;
}

/**
 * Body của PATCH /v0/attendance-sessions/:id.
 *
 * Mọi field đều optional, chỉ gửi field cần đổi. Backend còn chặn theo trạng thái:
 * - phiên `open`: chỉ được gửi `closeAt`
 * - roster đã khởi tạo (trước giờ mở 5 phút): không được gửi `participantCriteria`
 */
export interface UpdateAttendanceSessionRequest {
  title?: string;

  latitude?: number;
  longitude?: number;
  radius?: number;

  openAt?: string;
  closeAt?: string;

  participantCriteria?: UserFilterCriteria;
}
