export type Role = 'admin' | 'organizer' | 'participant';

export const ROLES: readonly Role[] = ['admin', 'organizer', 'participant'] as const;

export interface LoginRequest {
  username: string;
  password: string;
}

export interface GoogleLoginRequest {
  idToken: string;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  mustChangePassword?: boolean;
}

export interface RefreshRequest {
  refreshToken: string;
}

export interface RequestPasswordResetRequest {
  email: string;
}

export interface ConfirmPasswordResetRequest {
  email: string;
  code: string;
  newPassword: string;
}

export interface PasswordResetResponse {
  message: string;
}
