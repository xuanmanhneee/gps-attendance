import type {
  GoogleLoginRequest,
  LoginRequest,
  LoginResponse,
} from '@gps-attendance/shared';

import { httpClient } from './http';

export const authApi = {
  login(request: LoginRequest) {
    return httpClient.post<LoginResponse>('/v0/admin/auth/login', request);
  },
  googleLogin(request: GoogleLoginRequest) {
    return httpClient.post<LoginResponse>('/v0/admin/auth/google', request);
  },
  logout(refreshToken?: string) {
    return httpClient.post<null>('/v0/admin/auth/logout', {
      refreshToken,
    });
  },
};
