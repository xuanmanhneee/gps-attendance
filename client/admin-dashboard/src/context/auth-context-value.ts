import { createContext } from 'react';

import type {
  GoogleLoginRequest,
  LoginRequest,
  RequestMyEmailChangeRequest,
  UpdateMyProfileRequest,
  ConfirmMyEmailChangeRequest,
  MyEmailChangeStatusResponse,
  UserProfileResponse,
} from '@gps-attendance/shared';

/**
 * Hợp đồng dữ liệu và hành vi dùng chung của AuthContext.
 *
 * File này tách context object/type khỏi AuthProvider để file provider chỉ
 * export component, tương thích với Fast Refresh và rule
 * `react-refresh/only-export-components`.
 */
export interface AuthContextValue {
  user: UserProfileResponse | null;
  isLoading: boolean;
  login: (
    request: LoginRequest,
    rememberMe?: boolean,
  ) => Promise<UserProfileResponse>;
  reloadUser: () => Promise<void>;
  googleLogin: (
    request: GoogleLoginRequest,
  ) => Promise<UserProfileResponse>;
  updateProfile: (request: UpdateMyProfileRequest) => Promise<void>;
  requestEmailChange: (request: RequestMyEmailChangeRequest) => Promise<void>;
  getEmailChangeStatus: () => Promise<MyEmailChangeStatusResponse>;
  confirmEmailChange: (request: ConfirmMyEmailChangeRequest) => Promise<void>;
  logout: () => Promise<void>;
}

/** Context được AuthProvider cung cấp cho toàn bộ admin dashboard. */
export const AuthContext = createContext<AuthContextValue | null>(null);
