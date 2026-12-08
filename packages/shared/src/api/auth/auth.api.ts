import type { ApiResponse } from '../response';
import type {
  GoogleLoginRequest,
  LoginRequest,
  LoginResponse,
} from './auth.types';

import { http } from '../http';

export const authApi = {
  adminLogin(
    request: LoginRequest,
  ): Promise<ApiResponse<LoginResponse>> {
    return http.post<ApiResponse<LoginResponse>>(
      '/v0/admin/auth/login',
      request,
    );
  },

  adminGoogleLogin(
    request: GoogleLoginRequest,
  ): Promise<ApiResponse<LoginResponse>> {
    return http.post<ApiResponse<LoginResponse>>(
      '/v0/admin/auth/google',
      request,
    );
  },

  userLogin(
    request: LoginRequest,
  ): Promise<ApiResponse<LoginResponse>> {
    return http.post<ApiResponse<LoginResponse>>(
      '/v0/user/auth/login',
      request,
    );
  },

  userGoogleLogin(
    request: GoogleLoginRequest,
  ): Promise<ApiResponse<LoginResponse>> {
    return http.post<ApiResponse<LoginResponse>>(
      '/v0/user/auth/google',
      request,
    );
  },
};