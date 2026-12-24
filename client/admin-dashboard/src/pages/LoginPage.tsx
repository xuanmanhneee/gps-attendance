import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { GoogleLogin, type CredentialResponse } from '@react-oauth/google';
//icon
import { RiAccountCircleFill } from 'react-icons/ri';
import { FaLock } from 'react-icons/fa';
import { FaRegEyeSlash } from 'react-icons/fa';
import { FaRegEye } from 'react-icons/fa6';
import { useForm } from 'react-hook-form';
import { toast } from 'react-toastify';

import { ApiError, AuthErrorCode } from '@gps-attendance/shared';
import type { LoginRequest } from '@gps-attendance/shared';
import { useAuth } from '../hooks/useAuth';
import { getHomePath, ROUTE_PATHS } from '../routes/paths';
import campusBackground from '../../../mobile-client/assets/images/dlu-bg.jpg';
import campusLogo from '../../../mobile-client/assets/images/dlu-system-logo.png';

const LoginPage = () => {
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const togglePasswordView = () => setShowPassword(!showPassword);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginRequest>();

  const { login, googleLogin, isLoading } = useAuth();
  const googleClientConfigured = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);

  const handleLogin = async (data: LoginRequest) => {
    setLoginError(null);

    try {
      const currentUser = await login(data, rememberMe);

      toast.success('Đăng nhập thành công!');

      navigate(getHomePath(currentUser.role), { replace: true });
    } catch (error) {
      console.error('LOGIN ERROR:', error);
      console.error('instanceof ApiError:', error instanceof ApiError);

      if (error instanceof ApiError) {
        switch (error.code) {
          case AuthErrorCode.INVALID_CREDENTIALS:
            setLoginError('Sai tên đăng nhập hoặc mật khẩu.');
            break;
          case AuthErrorCode.ACCOUNT_NOT_LINKED:
            setLoginError('Tài khoản chưa được liên kết với hồ sơ người dùng.');
            break;
          case AuthErrorCode.ROLE_NOT_ALLOWED:
            setLoginError(
              'Tài khoản không có quyền đăng nhập vào trang quản trị.',
            );
            break;
          default: {
            const detail =
              error.message || 'Máy chủ trả về lỗi không xác định.';
            setLoginError(`Đăng nhập thất bại (${error.status}): ${detail}`);
          }
        }
        toast.error(error.message);
        return;
      }
      const message =
        error instanceof Error ? error.message : 'Lỗi không xác định.';
      setLoginError(
        `Không thể kết nối tới máy chủ. Kiểm tra backend và địa chỉ API. Chi tiết: ${message}`,
      );
      toast.error('Không thể kết nối tới máy chủ');
    }
  };

  const handleGoogleSuccess = async (response: CredentialResponse) => {
    if (!response.credential) {
      setLoginError('Google không trả về thông tin xác thực.');
      return;
    }

    setLoginError(null);
    try {
      const currentUser = await googleLogin({
        idToken: response.credential,
      });
      toast.success('Đăng nhập thành công!');
      navigate(getHomePath(currentUser.role), { replace: true });
    } catch (error) {
      const message =
        error instanceof ApiError
          ? error.code === AuthErrorCode.ACCOUNT_NOT_LINKED
            ? 'Email Google chưa được liên kết với tài khoản trong hệ thống.'
            : error.code === AuthErrorCode.ROLE_NOT_ALLOWED
              ? 'Tài khoản không có quyền đăng nhập vào trang quản trị.'
              : error.message
          : error instanceof Error
            ? error.message
            : 'Không thể đăng nhập bằng Google.';
      setLoginError(message);
      toast.error(message);
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-x-hidden bg-[#F7FBF8] px-4 py-8 text-slate-800 sm:py-12">
      <div className="fixed inset-0" aria-hidden="true">
        <img
          src={campusBackground}
          alt=""
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-white/60" />
        <div className="absolute inset-0 bg-gradient-to-br from-white/35 via-emerald-50/35 to-[#DCEFE1]/50" />
      </div>

      <div className="relative z-10 w-full max-w-md">
        <header className="mb-5 text-center">
          <div className="mx-auto mb-3 flex h-20 w-40 items-center justify-center rounded-full bg-white/80 p-2 shadow-lg shadow-emerald-950/10 backdrop-blur">
            <img
              src={campusLogo}
              alt="Logo Trường Đại học Đà Lạt"
              className="h-full w-full object-contain"
            />
          </div>
          <p className="text-sm font-bold tracking-[0.18em] text-[#004D25] sm:text-base">
            TRƯỜNG ĐẠI HỌC ĐÀ LẠT
          </p>
          <p className="mt-1 text-[11px] font-semibold tracking-[0.16em] text-[#006837] sm:text-xs">
            HỆ THỐNG ĐIỂM DANH THÔNG MINH
          </p>
        </header>

        <form
          className="flex w-full flex-col items-center gap-4 rounded-3xl border border-white/70 bg-white/95 p-6 shadow-2xl shadow-emerald-950/15 backdrop-blur-md sm:p-8"
          onSubmit={handleSubmit(handleLogin)}
        >
          <div className="text-center">
            <h1 className="text-2xl font-bold text-[#004D25]">Đăng nhập</h1>
            <p className="mt-1 text-sm text-slate-500">
              Vui lòng đăng nhập để tiếp tục
            </p>
          </div>

          <div className="w-full space-y-3">
            <label
              htmlFor="username"
              className="block text-xs font-semibold text-slate-700"
            >
              Tài khoản
            </label>
            <div className="flex w-full items-center gap-3 rounded-xl border border-emerald-100 bg-slate-50 px-3 py-3 text-[#006837] transition focus-within:border-[#006837] focus-within:ring-2 focus-within:ring-emerald-100">
              <RiAccountCircleFill
                className="shrink-0 text-lg"
                aria-hidden="true"
              />
              <input
                id="username"
                type="text"
                placeholder="Username hoặc email"
                autoComplete="username"
                {...register('username', {
                  required: 'Vui lòng nhập Username',
                })}
                className="w-full bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 sm:text-base"
              />
            </div>
            {errors.username && (
              <span className="block text-xs text-red-600">
                {errors.username.message}
              </span>
            )}

            <label
              htmlFor="password"
              className="block pt-1 text-xs font-semibold text-slate-700"
            >
              Mật khẩu
            </label>
            <div className="flex w-full items-center gap-3 rounded-xl border border-emerald-100 bg-slate-50 px-3 py-3 text-[#006837] transition focus-within:border-[#006837] focus-within:ring-2 focus-within:ring-emerald-100">
              <FaLock className="shrink-0 text-sm" aria-hidden="true" />
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                placeholder="Nhập mật khẩu"
                autoComplete="current-password"
                {...register('password', {
                  required: 'Vui lòng nhập Password',
                })}
                className="w-full bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 sm:text-base"
              />
              <button
                type="button"
                className="shrink-0 text-slate-500 hover:text-[#006837]"
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                onClick={togglePasswordView}
              >
                {showPassword ? <FaRegEye /> : <FaRegEyeSlash />}
              </button>
            </div>
            {errors.password && (
              <span className="block text-xs text-red-600">
                {errors.password.message}
              </span>
            )}
          </div>

          <div className="flex w-full flex-wrap items-center justify-between gap-2 text-sm">
            <label className="flex items-center gap-2 text-slate-600">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(event) => setRememberMe(event.target.checked)}
                className="accent-[#006837]"
              />
              Ghi nhớ đăng nhập trong 14 ngày
            </label>
            <Link
              to={ROUTE_PATHS.forgotPassword}
              className="font-semibold text-[#006837] transition hover:text-[#004D25] hover:underline"
            >
              Quên mật khẩu?
            </Link>
          </div>

          {loginError && (
            <div
              role="alert"
              className="w-full rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-left text-sm text-red-700"
            >
              {loginError}
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="mt-1 w-full rounded-xl bg-[#006837] px-4 py-3 text-sm font-bold text-white shadow-md shadow-emerald-900/15 transition hover:bg-[#00552D] disabled:cursor-not-allowed disabled:opacity-50 sm:text-base"
          >
            {isLoading ? 'Đang đăng nhập...' : 'ĐĂNG NHẬP'}
          </button>

          <div className="flex w-full items-center gap-3 py-1">
            <div className="h-px flex-1 bg-emerald-100" />
            <span className="text-xs font-semibold text-slate-400">HOẶC</span>
            <div className="h-px flex-1 bg-emerald-100" />
          </div>

          <div className="flex w-full flex-col items-center gap-2">
            {googleClientConfigured ? (
              <div
                className={isLoading ? 'pointer-events-none opacity-50' : ''}
              >
                <GoogleLogin
                  onSuccess={handleGoogleSuccess}
                  onError={() => {
                    setLoginError('Không thể hoàn tất đăng nhập Google.');
                  }}
                  text="signin_with"
                  shape="rectangular"
                />
              </div>
            ) : (
              <p className="text-center text-xs text-slate-500">
                Đăng nhập Google chưa được cấu hình.
              </p>
            )}
          </div>
        </form>
      </div>
    </main>
  );
};

export default LoginPage;
