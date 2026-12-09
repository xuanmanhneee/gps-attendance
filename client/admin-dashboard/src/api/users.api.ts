import type {
  ConfirmMyEmailChangeRequest,
  MyEmailChangeStatusResponse,
  RequestMyEmailChangeRequest,
  UpdateMyProfileRequest,
  UserProfileResponse,
} from '@gps-attendance/shared';
import { httpClient } from './http';
import type { DirectoryUser } from '../types/tag';

export const usersApi = {
  getMe() {
    return httpClient.get<UserProfileResponse>('/v0/users/me');
  },

  updateMe(request: UpdateMyProfileRequest) {
    return httpClient.patch<UserProfileResponse>('/v0/users/me', request);
  },

  requestEmailChange(request: RequestMyEmailChangeRequest) {
    return httpClient.post<{ message: string }>(
      '/v0/users/me/email-change/request',
      request,
    );
  },

  getEmailChangeStatus() {
    return httpClient.getFresh<MyEmailChangeStatusResponse>(
      '/v0/users/me/email-change/status',
    );
  },

  confirmEmailChange(request: ConfirmMyEmailChangeRequest) {
    return httpClient.post<UserProfileResponse>(
      '/v0/users/me/email-change/confirm',
      request,
    );
  },

  /**
   * Danh sách user để hiển thị tên khi gán tag.
   *
   * Endpoint `GET /v0/users` đã có ở backend (trả về `User[]`, dư field so với
   * `DirectoryUser`). Hook kiểm tra shape và chỉ giữ `id/code/fullname`;
   * khi lỗi, panel assignment fallback hiển thị `ID {id}`.
   */
  getAll(fresh = false) {
    return (fresh ? httpClient.getFresh : httpClient.get)<DirectoryUser[]>(
      '/v0/users',
    );
  },
};
