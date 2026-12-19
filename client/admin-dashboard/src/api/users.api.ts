import type { DashboardUser } from '../context/auth-context-value';
import type { UserProfileResponse } from '@gps-attendance/shared';
import { httpClient } from './http';
import type {
  AdminUser,
  CreateAccountWithUserRequest,
} from '../types/admin-user';

export const usersApi = {
  async getMe(): Promise<DashboardUser> {
    const [profile, access] = await Promise.all([
      httpClient.getFresh<UserProfileResponse>('/v2/users/me'),
      httpClient.getFresh<Omit<DashboardUser, keyof UserProfileResponse>>(
        '/v2/admin/auth/access',
      ),
    ]);
    return { ...profile, ...access };
  },

  /**
   * Danh sách user để hiển thị tên khi gán tag.
   *
   * Endpoint `GET /v2/users` đã có ở backend (trả về `User[]`, dư field so với
   * `DirectoryUser`). Hook kiểm tra shape và chỉ giữ `id/code/fullname`;
   * khi lỗi, panel assignment fallback hiển thị `ID {id}`.
   */
  getAll(fresh = false) {
    return (fresh ? httpClient.getFresh : httpClient.get)<AdminUser[]>(
      '/v2/users',
    );
  },

  createAccountWithUser(request: CreateAccountWithUserRequest) {
    return httpClient.post<{ user: AdminUser }>('/v2/accounts', request);
  },
};
