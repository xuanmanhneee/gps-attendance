import type { UserProfileResponse } from '@gps-attendance/shared';
import { httpClient } from './http';
import type {
  AdminUser,
  CreateAccountWithUserRequest,
} from '../types/admin-user';

export const usersApi = {
  getMe() {
    return httpClient.get<UserProfileResponse>('/v0/users/me');
  },

  /**
   * Danh sách user để hiển thị tên khi gán tag.
   *
   * Endpoint `GET /v0/users` đã có ở backend (trả về `User[]`, dư field so với
   * `DirectoryUser`). Hook kiểm tra shape và chỉ giữ `id/code/fullname`;
   * khi lỗi, panel assignment fallback hiển thị `ID {id}`.
   */
  getAll(fresh = false) {
    return (fresh ? httpClient.getFresh : httpClient.get)<AdminUser[]>(
      '/v0/users',
    );
  },

  createAccountWithUser(request: CreateAccountWithUserRequest) {
    return httpClient.post<{ user: AdminUser }>('/v0/accounts', request);
  },
};
