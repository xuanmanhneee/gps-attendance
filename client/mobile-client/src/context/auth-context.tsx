import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

import {
  ApiError,
  DeviceTrustErrorCode,
  isRetryableApiError,
  type UserProfileResponse,
} from '@gps-attendance/shared';

import { Alert } from 'react-native';
import { DeviceKeyUnavailable, registerDevice } from '../services/device-proof';
import { authApi } from '../api/auth.api';
import { userApi } from '../api/user.api';
import {
  getRefreshToken,
  removeTokens,
  restoreTokens,
  saveTokens,
  subscribeToAccessToken,
} from '../services/token';

type Registration = { code: string } & (
  | { device: Awaited<ReturnType<typeof registerDevice>>; error?: never }
  | { error: string; device?: never }
);

interface AuthContextType {
  registration: Registration | null;
  retryRegistration: () => void;
  user: UserProfileResponse | null;
  token: string | null;
  isLoading: boolean;
  isSignedIn: boolean;
  /** Còn token nhưng chưa tải được profile (lỗi tạm thời): hiện màn hình thử lại. */
  profileUnavailable: boolean;
  retryProfile: () => Promise<void>;
  login: (
    username: string,
    password: string,
    rememberMe: boolean,
  ) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (user: UserProfileResponse | null) => void;
}

const PROFILE_MAX_ATTEMPTS = 3;
const PROFILE_BASE_DELAY_MS = 500;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// Backoff luỹ thừa + jitter để nhiều máy cùng mở app lúc server quá tải
// không thử lại đồng loạt.
const backoffDelay = (attempt: number) =>
  PROFILE_BASE_DELAY_MS * 2 ** attempt * (0.5 + Math.random());

function isAuthFailure(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfileResponse | null>(null);
  const [registration, setRegistration] = useState<Registration | null>(null);
  const [registrationAttempt, setRegistrationAttempt] = useState(0);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [profileUnavailable, setProfileUnavailable] = useState(false);

  useEffect(() => {
    setRegistration(null);
    if (user?.role !== 'participant') return;
    let active = true;
    const code = user.code;
    void registerDevice().then(
      (device) => {
        if (!active) return;
        setRegistration({ code, device });
        if (device.sharedWarning) {
          Alert.alert(
            'Cảnh báo dùng chung thiết bị',
            'Máy này được dùng bởi hai tài khoản cùng tham gia một phiên đang mở. Cả hai được cảnh báo, chưa cộng điểm vì đăng nhập. Xem chi tiết trong Tài khoản.',
          );
        }
      },
      (error: unknown) => {
        if (!active) return;
        setRegistration({
          code,
          error:
            error instanceof DeviceKeyUnavailable
              ? 'Không mở được khóa thiết bị. Hãy mở khóa điện thoại và dùng bản cài Android hoặc iOS có hỗ trợ ký.'
              : error instanceof ApiError &&
                  error.code === DeviceTrustErrorCode.INVALID_PROOF
                ? 'Không xác minh được khóa của máy này. Hãy thử lại hoặc liên hệ người tổ chức để kiểm tra liên kết.'
                : 'Chưa đăng ký được thiết bị. Hãy kiểm tra kết nối rồi thử lại. Ứng dụng cũng sẽ thử lại khi điểm danh.',
        });
      },
    );
    return () => {
      active = false;
    };
  }, [user?.code, user?.role, registrationAttempt]);

  // Chỉ lỗi xác thực (401 sau khi refresh thất bại, http.ts đã xoá token) mới
  // làm mất phiên. Lỗi tạm thời / lỗi khác giữ token và báo "chưa tải được
  // profile" để người dùng thử lại.
  const loadProfile = useCallback(async () => {
    setProfileUnavailable(false);

    for (let attempt = 0; attempt < PROFILE_MAX_ATTEMPTS; attempt++) {
      try {
        setUser(await userApi.getProfile());
        return;
      } catch (error) {
        console.error('Failed to load profile:', error);

        if (isAuthFailure(error)) {
          await removeTokens();
          setToken(null);
          setUser(null);
          return;
        }

        const canRetry =
          isRetryableApiError(error) && attempt < PROFILE_MAX_ATTEMPTS - 1;
        if (!canRetry) {
          setProfileUnavailable(true);
          return;
        }
        await sleep(backoffDelay(attempt));
      }
    }
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToAccessToken((accessToken) => {
      setToken(accessToken);
      if (!accessToken) {
        setUser(null);
        setRegistration(null);
        setProfileUnavailable(false);
      }
    });
    async function restoreAuth() {
      try {
        const savedTokens = await restoreTokens();
        if (savedTokens) await loadProfile();
      } finally {
        setIsLoading(false);
      }
    }
    void restoreAuth();
    return unsubscribe;
  }, [loadProfile]);

  const retryProfile = async () => {
    setIsLoading(true);
    try {
      await loadProfile();
    } finally {
      setIsLoading(false);
    }
  };

  const login = async (
    username: string,
    password: string,
    rememberMe: boolean,
  ) => {
    try {
      setIsLoading(true);

      const response = await authApi.login(username, password);

      await saveTokens(response, rememberMe);

      const profile = await userApi.getProfile();
      setUser(profile);
    } catch (error) {
      console.error('Login error:', error);

      await removeTokens();
      setToken(null);
      setUser(null);

      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    try {
      setIsLoading(true);

      const refreshToken = getRefreshToken();
      if (refreshToken) await authApi.logout(refreshToken);

      setUser(null);
      setToken(null);

      await removeTokens();
    } catch (error) {
      console.error('Logout error:', error);

      setUser(null);
      setToken(null);

      await removeTokens();

      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const value: AuthContextType = {
    registration:
      user?.role === 'participant' && registration?.code === user.code
        ? registration
        : null,
    retryRegistration: () => setRegistrationAttempt((n) => n + 1),
    user,
    token,
    isLoading,
    isSignedIn: !!user,
    profileUnavailable,
    retryProfile,
    login,
    logout,
    setUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);

  if (context === undefined) {
    throw new Error('useAuth must be used within AuthProvider');
  }

  return context;
}
