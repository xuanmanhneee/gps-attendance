import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  type ReactNode,
} from 'react';
import { AuthAPI } from '../api/auth.api';
import { ApiRequestError } from '../api/api';
import {
  getSession,
  removeToken,
  saveSession,
} from '../services/token-storage';
import {
  getToken as getInMemoryToken,
  removeToken as removeInMemoryToken,
  saveToken as saveInMemoryToken,
} from '../services/token';

export interface User {
  id: number;
  code: string;
  role: 'participant' | 'organizer' | 'admin';
  name: string;
  accountId: number;
  mustChangePassword: boolean;
}

const decodeTokenPayload = (token: string): Partial<User> => {
  try {
    const payload = token.split('.')[1];
    const normalizedPayload = payload.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(globalThis.atob(normalizedPayload));
    return {
      id: decoded.sub,
      accountId: 0,
      code: decoded.username,
      name: decoded.username,
      role: decoded.role,
      mustChangePassword: decoded.mustChangePassword === true,
    };
  } catch {
    return {};
  }
};

const isTokenExpired = (token: string): boolean => {
  try {
    const payload = token.split('.')[1];
    const normalizedPayload = payload.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(globalThis.atob(normalizedPayload));
    return typeof decoded.exp !== 'number' || decoded.exp * 1000 <= Date.now();
  } catch {
    return true;
  }
};

interface AuthContextType {
  user: User | null;
  token: string | null;
  lastLoginAt: string | null;
  isLoading: boolean;
  isSignedIn: boolean;
  login: (
    username: string,
    password: string,
    isLecturer?: boolean,
    rememberLogin?: boolean,
  ) => Promise<boolean>;
  googleLogin: (
    idToken: string,
    isLecturer?: boolean,
    rememberLogin?: boolean,
  ) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (user: User | null) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [lastLoginAt, setLastLoginAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Restore token and user on app start
  useEffect(() => {
    restoreToken();
  }, []);

  const restoreToken = async () => {
    try {
      const session = await getSession();
      let accessToken = session.accessToken;
      let savedRefreshToken = session.refreshToken;
      const savedUser = session.user as User | null;
      const savedLastLoginAt = session.lastLoginAt;

      if (
        session.rememberLogin &&
        savedUser &&
        (accessToken || savedRefreshToken)
      ) {
        if (!accessToken || isTokenExpired(accessToken)) {
          if (!savedRefreshToken) {
            await removeToken();
            return;
          }

          const response = await AuthAPI.refreshToken(
            savedRefreshToken,
            savedUser.role === 'organizer' || savedUser.role === 'admin',
          );
          if (!response.success) {
            await removeToken();
            return;
          }

          accessToken = response.data.accessToken;
          savedRefreshToken = response.data.refreshToken;
          await saveSession(
            accessToken,
            savedRefreshToken,
            savedUser,
            savedLastLoginAt ?? new Date().toISOString(),
            true,
          );
        }

        if (!accessToken) {
          await removeToken();
          return;
        }

        setToken(accessToken);
        setRefreshToken(savedRefreshToken);
        setUser(savedUser);
        await saveInMemoryToken(accessToken);
      } else if (accessToken || savedRefreshToken || savedUser) {
        setRefreshToken(null);
        await removeToken();
        await removeInMemoryToken();
      }

      if (savedLastLoginAt) {
        setLastLoginAt(savedLastLoginAt);
      }
    } catch (error) {
      console.error('Failed to restore token:', error);
      if (error instanceof ApiRequestError && error.status === 401) {
        try {
          await removeToken();
          await removeInMemoryToken();
        } catch (cleanupError) {
          console.error('Failed to clear the invalid session:', cleanupError);
        }
      }
    } finally {
      setIsLoading(false);
    }
  };

  const saveAuthenticatedSession = async (
    accessToken: string,
    nextRefreshToken: string,
    rememberLogin: boolean,
    fallbackUsername: string,
    mustChangePassword = false,
  ): Promise<User> => {
    const loginAt = new Date().toISOString();
    const payload = decodeTokenPayload(accessToken);
    const userData: User = {
      id: payload.id ?? 0,
      accountId: 0,
      code: payload.code ?? fallbackUsername,
      name: payload.name ?? fallbackUsername,
      role: (payload.role as 'participant' | 'organizer' | 'admin') ?? 'participant',
      mustChangePassword:
        mustChangePassword || payload.mustChangePassword === true,
    };

    setUser(userData);
    setToken(accessToken);
    setRefreshToken(nextRefreshToken);
    setLastLoginAt(loginAt);
    await saveInMemoryToken(accessToken);
    await saveSession(
      accessToken,
      nextRefreshToken,
      userData,
      loginAt,
      rememberLogin,
    );
    return userData;
  };

  const login = async (
    username: string,
    password: string,
    isLecturer = false,
    rememberLogin = false,
  ): Promise<boolean> => {
    try {
      setIsLoading(true);
      const response = await AuthAPI.login(username, password, isLecturer);

      if (response.success && response.data) {
        const userData = await saveAuthenticatedSession(
          response.data.accessToken,
          response.data.refreshToken,
          rememberLogin,
          username,
          response.data.mustChangePassword,
        );
        return userData.mustChangePassword;
      } else {
        throw new Error((!response.success && response.message) || 'Login failed');
      }
    } catch (error) {
      console.error('Login error:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const googleLogin = async (
    idToken: string,
    isLecturer = false,
    rememberLogin = false,
  ) => {
    try {
      setIsLoading(true);
      const response = await AuthAPI.loginWithGoogle(idToken, isLecturer);
      if (!response.success || !response.data) {
        throw new Error(
          (!response.success && response.message) || 'Google login failed',
        );
      }

      await saveAuthenticatedSession(
        response.data.accessToken,
        response.data.refreshToken,
        rememberLogin,
        'Google',
      );
    } catch (error) {
      console.error('Google login error:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    try {
      if (token || refreshToken) {
        await AuthAPI.logout(
          token ?? undefined,
          refreshToken ?? undefined,
        ).catch((error) => {
          console.error('Failed to revoke the server auth session:', error);
        });
      }
    } finally {
      setUser(null);
      setToken(null);
      setRefreshToken(null);
      setLastLoginAt(null);
      try {
        await removeToken();
      } finally {
        await removeInMemoryToken();
      }
    }
  };

  const value: AuthContextType = {
    user,
    token: token ?? getInMemoryToken(),
    lastLoginAt,
    isLoading,
    isSignedIn: !!user,
    login,
    googleLogin,
    logout,
    setUser,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
