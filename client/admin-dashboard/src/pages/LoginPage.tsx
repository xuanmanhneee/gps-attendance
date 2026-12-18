import { useNavigate } from 'react-router-dom';
import { useState } from 'react';
import {
  FiArrowRight,
  FiEye,
  FiEyeOff,
  FiLock,
  FiUser,
} from 'react-icons/fi';
import { useForm } from 'react-hook-form';
import { toast } from 'react-toastify';

import { ApiError, AuthErrorCode } from '@gps-attendance/shared';
import type { LoginRequest } from '@gps-attendance/shared';
import { ThemeToggle } from '../components/layout/ThemeToggle';
import { useAuth } from '../hooks/useAuth';
import { ROUTE_PATHS } from '../routes/paths';

type LoginFormValues = LoginRequest & { rememberMe: boolean };

const LoginPage = () => {
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const togglePasswordView = () => setShowPassword(!showPassword);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({ defaultValues: { rememberMe: false } });

  const { login, isLoading } = useAuth();

  const handleLogin = async (data: LoginFormValues) => {
    // Lấy lỗi từ backend theo error code thay vì hard-code cùng một chuỗi ở
    // nhiều component.
    const loginErrorMessages: Partial<Record<string, string>> = {
      [AuthErrorCode.INVALID_CREDENTIALS]:
        'Tên đăng nhập hoặc mật khẩu không đúng',
      [AuthErrorCode.ACCOUNT_NOT_LINKED]: 'Tài khoản chưa được liên kết',
      [AuthErrorCode.ROLE_NOT_ALLOWED]: 'Bạn không có quyền truy cập',
    };

    try {
      await login(
        { username: data.username, password: data.password },
        data.rememberMe,
      );

      toast.success('Đăng nhập thành công!');

      navigate(ROUTE_PATHS.overview, { replace: true });
    } catch (error) {
      if (error instanceof ApiError) {
        const message = error.code ? loginErrorMessages[error.code] : undefined;

        toast.error(message ?? error.message);
        return;
      }

      toast.error('Đăng nhập thất bại');
    }
  };

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-canvas px-4 py-10 text-ink lg:justify-end lg:pr-[7%] xl:pr-[10%]">
      {/* 3D Map background layer — tự động đảo sang Apple Maps Dark khi bật dark mode */}
      <div
        aria-hidden="true"
        className="login-bg-layer pointer-events-none absolute inset-0"
      />

      {/* Subtle directional wash so the map stays crisp while the card pops in both themes */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-canvas/15 to-canvas/75"
      />

      {/* Floating Theme Toggle */}
      <div className="absolute top-5 right-5 z-20 rounded-xl border border-line bg-surface/85 p-1 shadow-panel backdrop-blur-md">
        <ThemeToggle />
      </div>

      <form
        className="relative z-10 w-full max-w-[468px] space-y-6 rounded-[28px] border border-line bg-surface/92 p-8 shadow-[var(--shadow-float)] backdrop-blur-2xl sm:p-11"
        onSubmit={handleSubmit(handleLogin)}
      >
        <header className="mb-8 text-center">
          <div className="mx-auto mb-5 grid size-14 place-items-center rounded-2xl bg-accent-soft shadow-xs ring-1 ring-accent/20">
            <img src="/favicon.svg" alt="" className="size-8" />
          </div>
          <h1 className="font-display text-[28px] font-bold tracking-[-0.03em] text-ink sm:text-[30px]">
            Đăng nhập
          </h1>
          <p className="mt-1.5 text-[15px] text-muted">
            Hệ thống điểm danh GPS
          </p>
        </header>

        <div>
          <label
            htmlFor="username"
            className="text-[14px] font-semibold text-ink"
          >
            Tên đăng nhập
          </label>
          <div className="relative mt-2">
            <FiUser
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-muted-soft"
            />
            <input
              placeholder="Nhập tên đăng nhập"
              id="username"
              autoComplete="username"
              aria-invalid={!!errors.username}
              {...register('username', {
                required: 'Vui lòng nhập tên đăng nhập',
              })}
              className="login-input"
            />
          </div>
          {errors.username && (
            <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
              {errors.username.message}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="password"
            className="text-[14px] font-semibold text-ink"
          >
            Mật khẩu
          </label>
          <div className="relative mt-2">
            <FiLock
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-muted-soft"
            />
            <input
              placeholder="Nhập mật khẩu"
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              aria-invalid={!!errors.password}
              {...register('password', {
                required: 'Vui lòng nhập mật khẩu',
              })}
              className="login-input"
            />
            <button
              type="button"
              aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              onClick={togglePasswordView}
              className="absolute inset-y-0 right-0 grid w-12 place-items-center text-lg text-muted-soft transition-colors hover:text-ink"
            >
              {showPassword ? <FiEyeOff /> : <FiEye />}
            </button>
          </div>
          {errors.password && (
            <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
              {errors.password.message}
            </p>
          )}
        </div>

        <label className="flex w-fit cursor-pointer items-center gap-2.5 text-[14px] text-muted">
          <input
            type="checkbox"
            className="size-4 rounded accent-[var(--color-accent)]"
            {...register('rememberMe')}
          />
          Ghi nhớ đăng nhập
        </label>

        <button
          type="submit"
          disabled={isLoading}
          className="flex h-[52px] w-full items-center justify-center gap-2.5 rounded-xl bg-accent text-[15.5px] font-semibold text-white shadow-lg shadow-accent/25 transition hover:bg-accent-strong active:scale-[0.99] disabled:opacity-50"
        >
          {isLoading ? 'Đang đăng nhập…' : 'Đăng nhập'}
          <FiArrowRight className="size-[18px]" aria-hidden="true" />
        </button>
      </form>
    </main>
  );
};
export default LoginPage;
