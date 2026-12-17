import { useNavigate } from 'react-router-dom';
import { useState } from 'react';
import {
  FiArrowRight,
  FiEye,
  FiEyeOff,
  FiLock,
  FiMapPin,
  FiUser,
} from 'react-icons/fi';
import { useForm } from 'react-hook-form';
import { toast } from 'react-toastify';

import { ApiError, AuthErrorCode } from '@gps-attendance/shared';
import type { LoginRequest } from '@gps-attendance/shared';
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
    <main className="relative grid min-h-dvh place-items-center overflow-hidden bg-[#edf2f8] bg-[url('/attendance-map.svg')] bg-cover bg-center px-4 pt-40 pb-8 md:py-10">
      <div
        aria-hidden="true"
        className="absolute top-22 left-1/2 grid size-36 -translate-1/2 place-items-center rounded-full border border-blue-400/65 bg-blue-400/10 outline-1 outline-offset-12 outline-dashed outline-blue-400/35 md:top-1/2 md:left-[17%] md:size-[min(31vw,54vh)]"
      >
        <div className="absolute size-2/3 rounded-full border border-blue-400/25 bg-blue-400/5" />
        <span className="size-4 rounded-full border-[3px] border-white bg-blue-500 shadow-md ring-8 ring-blue-400/20" />
        <FiMapPin className="absolute bottom-[calc(50%+8px)] size-10 fill-blue-500 stroke-white stroke-[1.4] drop-shadow-md md:size-14" />
      </div>
      <form
        className="relative scheme-light w-full max-w-[424px] space-y-5 rounded-3xl border border-white bg-white/95 p-6 text-slate-900 shadow-[0_18px_60px_-20px_#35517545] backdrop-blur-md sm:p-9"
        onSubmit={handleSubmit(handleLogin)}
      >
        <header className="mb-7 text-center">
          <h1 className="text-3xl font-bold tracking-tight md:text-[32px]">
            Đăng nhập
          </h1>
          <p className="mt-2 text-[15px] text-slate-500">
            Hệ thống điểm danh GPS
          </p>
        </header>
        <div>
          <label htmlFor="username" className="font-semibold">
            Tên đăng nhập
          </label>
          <div className="relative mt-2">
            <FiUser
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-slate-500"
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
            <p role="alert" className="mt-1 text-sm text-danger">
              {errors.username.message}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="password" className="font-semibold">
            Mật khẩu
          </label>
          <div className="relative mt-2">
            <FiLock
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-slate-500"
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
              className="absolute inset-y-0 right-0 grid w-12 place-items-center text-lg text-slate-500 hover:text-slate-800"
            >
              {showPassword ? <FiEyeOff /> : <FiEye />}
            </button>
          </div>
          {errors.password && (
            <p role="alert" className="mt-1 text-sm text-danger">
              {errors.password.message}
            </p>
          )}
        </div>
        <label className="flex w-fit cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            className="size-4 accent-blue-600"
            {...register('rememberMe')}
          />
          Ghi nhớ đăng nhập
        </label>
        <button
          type="submit"
          disabled={isLoading}
          className="flex h-[50px] w-full items-center justify-center gap-3 rounded-xl bg-blue-600 text-[15px] font-semibold text-white shadow-lg shadow-blue-500/15 transition hover:brightness-110 disabled:opacity-50"
        >
          {isLoading ? 'Đang đăng nhập…' : 'Đăng nhập'}
          <FiArrowRight className="size-5" aria-hidden="true" />
        </button>
      </form>
    </main>
  );
};
export default LoginPage;
