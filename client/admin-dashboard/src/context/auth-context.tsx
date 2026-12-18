import { useEffect, useRef, useState, type ReactNode } from 'react';

import { ApiError, type LoginRequest } from '@gps-attendance/shared';

import { authApi } from '../api/auth.api';
import { clearGetCache } from '../api/http';
import { usersApi } from '../api/users.api';
import { tokenService } from '../services/token.service';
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

  const generation = useRef(0);
  const loadUser = async () => {
    const request = ++generation.current;
    const token = tokenService.get();

    if (!token && !tokenService.getRefresh()) {
      setIsLoading(false);
      return;
    }

    try {
      const profile = await usersApi.getMe();
      if (request === generation.current) setUser(profile);
    } catch (error) {
      if (request !== generation.current) return;
      if (
        error instanceof ApiError &&
        error.status === 401 &&
        tokenService.get() === token
      ) {
        tokenService.remove();
      }
      clearGetCache();
      setUser(null);
    } finally {
      if (request === generation.current) setIsLoading(false);
    }
  };

  useEffect(() => {
    const handleExpired = () => {
      generation.current++;
      setIsLoading(false);
      clearGetCache();
      setUser(null);
    };
    let pending = false;
    const reload = () => {
      if (pending) return;
      pending = true;
      void loadUser().finally(() => {
        pending = false;
      });
    };
    window.addEventListener('auth:forbidden', reload);
    window.addEventListener('auth:expired', handleExpired);
    // Tải user một lần khi mount. Mọi setState trong loadUser đều nằm sau
    // `await` nên không gây cascading render như rule suy đoán.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadUser();
    return () => {
      window.removeEventListener('auth:forbidden', reload);
      window.removeEventListener('auth:expired', handleExpired);
    };
  }, []);

  const login = async (request: LoginRequest, rememberMe: boolean) => {
    generation.current++;
    setIsLoading(true);

    try {
      const response = await authApi.login(request);
      tokenService.set(
        response.accessToken,
        rememberMe ? response.refreshToken : undefined,
      );
      clearGetCache();
      setUser(await usersApi.getMe());
    } catch (error) {
      tokenService.remove();
      clearGetCache();
      setUser(null);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = () => {
    generation.current++;
    const refreshToken = tokenService.getRefresh();
    tokenService.remove();
    clearGetCache();
    setUser(null);
    if (refreshToken) {
      void authApi.logout(refreshToken).catch(() => {
        console.warn('Không thể thu hồi phiên đăng nhập trên máy chủ.');
      });
    }
  };

  return (
    <AuthContext.Provider value={{ user, isLoading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};
