export type Role = 'admin' | 'organizer' | 'participant';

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
