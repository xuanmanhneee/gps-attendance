import { http } from './api';
import type {
  ApiResponse,
  ConfirmPasswordResetRequest,
  LoginResponse,
  PasswordResetResponse,
  RequestPasswordResetRequest,
} from '@gps-attendance/shared';

export const AuthAPI = {
  /**
   * Đăng nhập theo loại tài khoản được chọn trên màn hình mobile.
   */
  async login(
    username: string,
    password: string,
    isLecturer = false,
  ): Promise<ApiResponse<LoginResponse>> {
    const endpoint = isLecturer ? '/v0/admin/auth/login' : '/v0/user/auth/login';
    return http.post<ApiResponse<LoginResponse>>(endpoint, {
      username,
      password,
    });
  },

  async loginWithGoogle(
    idToken: string,
    isLecturer = false,
  ): Promise<ApiResponse<LoginResponse>> {
    const endpoint = isLecturer
      ? '/v0/admin/auth/google'
      : '/v0/user/auth/google';
    return http.post<ApiResponse<LoginResponse>>(endpoint, { idToken });
  },

  requestPasswordReset(
    request: RequestPasswordResetRequest,
  ): Promise<ApiResponse<PasswordResetResponse>> {
    return http.post<ApiResponse<PasswordResetResponse>>(
      '/v0/auth/forgot-password/request',
      request,
    );
  },

  confirmPasswordReset(
    request: ConfirmPasswordResetRequest,
  ): Promise<ApiResponse<PasswordResetResponse>> {
    return http.post<ApiResponse<PasswordResetResponse>>(
      '/v0/auth/forgot-password/confirm',
      request,
    );
  },

  /**
   * Đăng xuất (nếu cần invalidate token trên server)
   */
  async logout(
    token?: string,
    refreshToken?: string,
  ): Promise<ApiResponse<null>> {
    return http.post<ApiResponse<null>>(
      '/v0/user/auth/logout',
      { refreshToken },
      token,
    );
  },

  /**
   * Làm mới token (refresh token)
   */
  async refreshToken(
    token: string,
    isLecturer = false,
  ): Promise<ApiResponse<LoginResponse>> {
    const endpoint = isLecturer
      ? '/v0/admin/auth/refresh'
      : '/v0/user/auth/refresh';
    return http.post<ApiResponse<LoginResponse>>(
      endpoint,
      { refreshToken: token },
    );
  },

  changePassword(
    currentPassword: string,
    newPassword: string,
    token: string,
  ): Promise<ApiResponse<{ mustChangePassword: false }>> {
    return http.post<ApiResponse<{ mustChangePassword: false }>>(
      '/v0/user/auth/password/change',
      { currentPassword, newPassword },
      token,
    );
  },
};

export const authApi = {
  async login(username: string, password: string): Promise<LoginResponse> {
    const res = await AuthAPI.login(username, password);
    if (!res.success) {
      throw new Error(res.message || 'Login failed');
    }
    return res.data;
  },
  async logout(token?: string, refreshToken?: string): Promise<void> {
    await AuthAPI.logout(token, refreshToken);
  },
  async refreshToken(token: string) {
    const res = await AuthAPI.refreshToken(token);
    if (!res.success) {
      throw new Error(res.message || 'Failed to refresh token');
    }
    return res.data;
  },
};
