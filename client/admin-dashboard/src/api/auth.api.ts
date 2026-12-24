import type {
  ConfirmPasswordResetRequest,
  GoogleLoginRequest,
  LoginRequest,
  PasswordResetResponse,
  RequestPasswordResetRequest,
} from '@gps-attendance/shared';

import { httpClient, type WebAuthResponse } from './http';

export const authApi = {
  login(request: LoginRequest, rememberMe = false) {
    return httpClient.post<WebAuthResponse>('/v0/admin/auth/login', {
      ...request,
      rememberMe,
    });
  },
  googleLogin(request: GoogleLoginRequest) {
    return httpClient.post<WebAuthResponse>('/v0/admin/auth/google', request);
  },
  csrf() {
    return httpClient.get<{ csrfToken: string }>('/v0/admin/auth/csrf');
  },
  refresh() {
    return httpClient.post<WebAuthResponse>('/v0/admin/auth/refresh');
  },
  changePassword(request: { currentPassword: string; newPassword: string }) {
    return httpClient.post<{ mustChangePassword: false }>(
      '/v0/admin/auth/password/change',
      request,
    );
  },
  requestPasswordReset(request: RequestPasswordResetRequest) {
    return httpClient.post<PasswordResetResponse>(
      '/v0/auth/forgot-password/request',
      request,
    );
  },
  confirmPasswordReset(request: ConfirmPasswordResetRequest) {
    return httpClient.post<PasswordResetResponse>(
      '/v0/auth/forgot-password/confirm',
      request,
    );
  },
  logout() {
    return httpClient.post<null>('/v0/admin/auth/logout');
  },
};
