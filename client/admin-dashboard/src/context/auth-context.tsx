import { useEffect, useState, type ReactNode } from 'react';

import type {
  ConfirmMyEmailChangeRequest,
  LoginRequest,
  RequestMyEmailChangeRequest,
  UpdateMyProfileRequest,
} from '@gps-attendance/shared';

import { authApi } from '../api/auth.api';
import { clearGetCache } from '../api/http';
import { usersApi } from '../api/users.api';
import { tokenService } from '../services/token.service';
import { csrfTokenService } from '../services/csrf-token.service';
import { AuthContext } from './auth-context-value';
import type { AuthContextValue } from './auth-context-value';

/**
 * Cung cấp trạng thái xác thực cho admin dashboard.
 *
 * AuthProvider chịu trách nhiệm khôi phục user từ access token, đăng nhập và
 * đăng xuất. Context object và type được đặt riêng trong
 * `auth-context-value.ts` để tách state contract khỏi provider component.
 */
export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<AuthContextValue['user']>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadUser = async () => {
    const token = tokenService.get();

    try {
      if (!token) {
        const { csrfToken } = await authApi.csrf();
        csrfTokenService.set(csrfToken);
        const session = await authApi.refresh();
        tokenService.set(session.accessToken);
        csrfTokenService.set(session.csrfToken);
      }
      setUser(await usersApi.getMe());
    } catch {
      tokenService.remove();
      csrfTokenService.clear();
      clearGetCache();
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const handleExpired = () => {
      tokenService.remove();
      clearGetCache();
      setUser(null);
    };
    window.addEventListener('auth:expired', handleExpired);
    // Tải user một lần khi mount. Mọi setState trong loadUser đều nằm sau
    // `await` nên không gây cascading render như rule suy đoán.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadUser();
    return () => window.removeEventListener('auth:expired', handleExpired);
  }, []);

  const establishSession = async (
    session: { accessToken: string; csrfToken: string },
    rememberMe = false,
  ) => {
    tokenService.set(session.accessToken, rememberMe);
    csrfTokenService.set(session.csrfToken);
    clearGetCache();
    const currentUser = await usersApi.getMe();
    setUser(currentUser);
    return currentUser;
  };

  const login = async (request: LoginRequest, rememberMe = false) => {
    setIsLoading(true);

    try {
      const response = await authApi.login(request, rememberMe);
      return await establishSession(response, rememberMe);
    } catch (error) {
      tokenService.remove();
      csrfTokenService.clear();
      clearGetCache();
      setUser(null);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const googleLogin = async (request: { idToken: string }) => {
    setIsLoading(true);

    try {
      const response = await authApi.googleLogin(request);
      return await establishSession(response);
    } catch (error) {
      tokenService.remove();
      csrfTokenService.clear();
      clearGetCache();
      setUser(null);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const updateProfile = async (request: UpdateMyProfileRequest) => {
    const updatedUser = await usersApi.updateMe(request);
    clearGetCache();
    setUser(updatedUser);
  };

  const reloadUser = async () => {
    const updatedUser = await usersApi.getMe();
    setUser(updatedUser);
  };

  const requestEmailChange = async (request: RequestMyEmailChangeRequest) => {
    await usersApi.requestEmailChange(request);
  };

  const getEmailChangeStatus = async () => usersApi.getEmailChangeStatus();

  const confirmEmailChange = async (request: ConfirmMyEmailChangeRequest) => {
    const updatedUser = await usersApi.confirmEmailChange(request);
    clearGetCache();
    setUser(updatedUser);
  };

  const logout = async () => {
    const accessToken = tokenService.get();
    const refreshToken = tokenService.getRefresh();
    const logoutRequest =
      accessToken || refreshToken ? authApi.logout() : undefined;
    tokenService.remove();
    csrfTokenService.clear();
    clearGetCache();
    setUser(null);

    if (logoutRequest) {
      try {
        await logoutRequest;
      } catch (error) {
        console.error('Failed to revoke the server auth session:', error);
      }
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        login,
        reloadUser,
        googleLogin,
        updateProfile,
        requestEmailChange,
        getEmailChangeStatus,
        confirmEmailChange,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
