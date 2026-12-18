import type { GoogleLoginRequest, LoginRequest } from '@gps-attendance/shared';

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
  logout() {
    return httpClient.post<null>('/v0/admin/auth/logout');
  },
};
