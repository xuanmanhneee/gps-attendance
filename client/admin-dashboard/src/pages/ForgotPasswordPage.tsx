import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  MdArrowBack,
  MdCheckCircle,
  MdEmail,
  MdLock,
  MdMarkEmailRead,
  MdPin,
} from 'react-icons/md';
import { FaRegEyeSlash } from 'react-icons/fa';
import { FaRegEye } from 'react-icons/fa6';
import { toast } from 'react-toastify';

import { ApiError } from '@gps-attendance/shared';
import { authApi } from '../api/auth.api';
import { ROUTE_PATHS } from '../routes/paths';
import campusBackground from '../../../mobile-client/assets/images/dlu-bg.jpg';
import campusLogo from '../../../mobile-client/assets/images/dlu-system-logo.png';

const isValidEmail = (email: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

const resolveErrorMessage = (error: unknown, fallback: string): string => {
  if (error instanceof ApiError) {
    return error.message || fallback;
  }
  return error instanceof Error ? error.message : fallback;
};

const ForgotPasswordPage = () => {
  const navigate = useNavigate();
  const [step, setStep] = useState<'email' | 'confirm'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [isRequesting, setIsRequesting] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const redirectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => {
      setCooldown((remaining) => Math.max(0, remaining - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  useEffect(
    () => () => {
      if (redirectTimer.current) clearTimeout(redirectTimer.current);
    },
    [],
  );

  const handleRequestCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!isValidEmail(trimmedEmail)) {
      setErrorMessage('Vui lòng nhập địa chỉ email hợp lệ.');
      return;
    }

    try {
      setIsRequesting(true);
      await authApi.requestPasswordReset({ email: trimmedEmail });
      setStep('confirm');
      setCooldown(60);
      setCode('');
      toast.success('Đã xử lý yêu cầu gửi mã xác nhận.');
    } catch (error) {
      const message = resolveErrorMessage(
        error,
        'Không thể gửi mã xác nhận. Vui lòng thử lại.',
      );
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setIsRequesting(false);
    }
  };

  const handleResendCode = async () => {
    if (cooldown > 0 || isResending) return;
    setErrorMessage(null);

    try {
      setIsResending(true);
      await authApi.requestPasswordReset({ email: email.trim() });
      setCooldown(60);
      setCode('');
      toast.success('Đã gửi lại mã xác nhận nếu email hợp lệ.');
    } catch (error) {
      const message = resolveErrorMessage(
        error,
        'Không thể gửi lại mã. Vui lòng thử lại sau.',
      );
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setIsResending(false);
    }
  };

  const handleConfirmReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    if (!/^\d{6}$/.test(code)) {
      setErrorMessage('Mã xác nhận phải gồm 6 chữ số.');
      return;
    }
    if (newPassword.length < 8) {
      setErrorMessage('Mật khẩu mới cần ít nhất 8 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('Vui lòng nhập lại mật khẩu mới cho chính xác.');
      return;
    }

    try {
      setIsConfirming(true);
      await authApi.confirmPasswordReset({
        email: email.trim(),
        code,
        newPassword,
      });
      setSuccess(true);
      toast.success('Đặt lại mật khẩu thành công!');
      redirectTimer.current = setTimeout(() => {
        navigate(ROUTE_PATHS.login, { replace: true });
      }, 1500);
    } catch (error) {
      const message = resolveErrorMessage(
        error,
        'Không thể cập nhật mật khẩu. Vui lòng thử lại.',
      );
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setIsConfirming(false);
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-x-hidden bg-page px-4 py-8 text-ink sm:py-12">
      <div className="fixed inset-0" aria-hidden="true">
        <img
          src={campusBackground}
          alt=""
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-white/60" />
        <div className="absolute inset-0 bg-gradient-to-br from-white/35 via-green-50/35 to-green-100/50" />
      </div>

      <div className="relative z-10 w-full max-w-md">
        <header className="mb-5 text-center">
          <div className="mx-auto mb-3 flex h-20 w-40 items-center justify-center rounded-full bg-white/80 p-2 shadow-lg shadow-green-950/10 backdrop-blur">
            <img
              src={campusLogo}
              alt="Logo Trường Đại học Đà Lạt"
              className="h-full w-full object-contain"
            />
          </div>
          <p className="text-sm font-bold tracking-[0.18em] text-green-900 sm:text-base">
            TRƯỜNG ĐẠI HỌC ĐÀ LẠT
          </p>
          <p className="mt-1 text-[11px] font-semibold tracking-[0.16em] text-green-700 sm:text-xs">
            HỆ THỐNG ĐIỂM DANH THÔNG MINH
          </p>
        </header>

        <section className="flex w-full flex-col gap-4 rounded-3xl border border-white/70 bg-white/95 p-6 shadow-2xl shadow-green-950/15 backdrop-blur-md sm:p-8">
          <Link
            to={ROUTE_PATHS.login}
            className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-green-800 transition hover:text-green-700 hover:underline"
          >
            <MdArrowBack aria-hidden="true" className="text-base" />
            Quay lại đăng nhập
          </Link>

          <div>
            <h1 className="text-2xl font-bold text-green-900">Quên mật khẩu</h1>
            <p className="mt-1 text-sm text-muted">
              {step === 'email'
                ? 'Nhập email đã xác minh để nhận mã đặt lại mật khẩu.'
                : `Nhập mã đã gửi đến ${email.trim()}.`}
            </p>
          </div>

          {success ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-green-200 bg-green-50 p-3.5 text-sm text-green-900"
            >
              <MdCheckCircle
                aria-hidden="true"
                className="mt-0.5 shrink-0 text-lg text-green-700"
              />
              <p>
                Mật khẩu đã được cập nhật. Đang quay về màn hình đăng nhập...
              </p>
            </div>
          ) : step === 'email' ? (
            <form onSubmit={handleRequestCode} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="reset-email"
                  className="mb-1.5 block text-xs font-semibold text-ink"
                >
                  Email
                </label>
                <div className="flex w-full items-center gap-3 rounded-xl border border-green-100 bg-page px-3 py-3 text-green-700 transition focus-within:border-green-700 focus-within:ring-2 focus-within:ring-green-100">
                  <MdEmail aria-hidden="true" className="shrink-0 text-lg" />
                  <input
                    id="reset-email"
                    type="email"
                    autoComplete="email"
                    placeholder="Nhập email đã xác minh"
                    value={email}
                    disabled={isRequesting}
                    onChange={(event) => setEmail(event.target.value)}
                    className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted-soft disabled:cursor-not-allowed sm:text-base"
                  />
                </div>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                >
                  {errorMessage}
                </div>
              )}

              <button
                type="submit"
                disabled={isRequesting || !email.trim()}
                className="w-full rounded-xl bg-green-700 px-4 py-3 text-sm font-bold text-white shadow-md shadow-green-900/15 transition hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50 sm:text-base"
              >
                {isRequesting ? 'Đang gửi mã...' : 'GỬI MÃ XÁC NHẬN'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleConfirmReset} className="space-y-3.5" noValidate>
              <div className="flex items-start gap-2.5 rounded-xl border border-green-200 bg-green-50 p-3 text-xs leading-5 text-green-900">
                <MdMarkEmailRead
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-lg text-green-700"
                />
                <p>
                  Nếu email thuộc một tài khoản đã xác minh, mã xác nhận sẽ được
                  gửi đến hộp thư. Mã có hiệu lực trong 5 phút.
                </p>
              </div>

              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setCode('');
                    setErrorMessage(null);
                  }}
                  className="font-semibold text-green-700 hover:text-green-800 hover:underline"
                >
                  Đổi email
                </button>
                <button
                  type="button"
                  disabled={cooldown > 0 || isResending}
                  onClick={() => void handleResendCode()}
                  className="font-semibold text-green-700 hover:text-green-800 hover:underline disabled:cursor-not-allowed disabled:text-muted-soft disabled:no-underline"
                >
                  {isResending
                    ? 'Đang gửi lại...'
                    : cooldown > 0
                      ? `Gửi lại mã sau ${cooldown}s`
                      : 'Gửi lại mã'}
                </button>
              </div>

              <div>
                <label
                  htmlFor="reset-code"
                  className="mb-1.5 block text-xs font-semibold text-ink"
                >
                  Mã xác nhận 6 số
                </label>
                <div className="flex w-full items-center gap-3 rounded-xl border border-green-100 bg-page px-3 py-3 text-green-700 transition focus-within:border-green-700 focus-within:ring-2 focus-within:ring-green-100">
                  <MdPin aria-hidden="true" className="shrink-0 text-lg" />
                  <input
                    id="reset-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="000000"
                    value={code}
                    disabled={isConfirming}
                    onChange={(event) =>
                      setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                    className="w-full bg-transparent text-sm tracking-[0.2em] text-ink outline-none placeholder:tracking-normal placeholder:text-muted-soft disabled:cursor-not-allowed sm:text-base"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="reset-new-password"
                  className="mb-1.5 block text-xs font-semibold text-ink"
                >
                  Mật khẩu mới
                </label>
                <div className="flex w-full items-center gap-3 rounded-xl border border-green-100 bg-page px-3 py-3 text-green-700 transition focus-within:border-green-700 focus-within:ring-2 focus-within:ring-green-100">
                  <MdLock aria-hidden="true" className="shrink-0 text-lg" />
                  <input
                    id="reset-new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    maxLength={128}
                    placeholder="Tối thiểu 8 ký tự"
                    value={newPassword}
                    disabled={isConfirming}
                    onChange={(event) => setNewPassword(event.target.value)}
                    className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted-soft disabled:cursor-not-allowed sm:text-base"
                  />
                  <button
                    type="button"
                    className="shrink-0 text-muted hover:text-green-700"
                    aria-label={
                      showNewPassword ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'
                    }
                    onClick={() => setShowNewPassword((visible) => !visible)}
                  >
                    {showNewPassword ? <FaRegEye /> : <FaRegEyeSlash />}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="reset-confirm-password"
                  className="mb-1.5 block text-xs font-semibold text-ink"
                >
                  Nhập lại mật khẩu mới
                </label>
                <div className="flex w-full items-center gap-3 rounded-xl border border-green-100 bg-page px-3 py-3 text-green-700 transition focus-within:border-green-700 focus-within:ring-2 focus-within:ring-green-100">
                  <MdLock aria-hidden="true" className="shrink-0 text-lg" />
                  <input
                    id="reset-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    maxLength={128}
                    placeholder="Nhập lại mật khẩu mới"
                    value={confirmPassword}
                    disabled={isConfirming}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted-soft disabled:cursor-not-allowed sm:text-base"
                  />
                  <button
                    type="button"
                    className="shrink-0 text-muted hover:text-green-700"
                    aria-label={
                      showConfirmPassword
                        ? 'Ẩn mật khẩu xác nhận'
                        : 'Hiện mật khẩu xác nhận'
                    }
                    onClick={() =>
                      setShowConfirmPassword((visible) => !visible)
                    }
                  >
                    {showConfirmPassword ? <FaRegEye /> : <FaRegEyeSlash />}
                  </button>
                </div>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                >
                  {errorMessage}
                </div>
              )}

              <button
                type="submit"
                disabled={
                  isConfirming ||
                  code.length !== 6 ||
                  !newPassword ||
                  !confirmPassword
                }
                className="w-full rounded-xl bg-green-700 px-4 py-3 text-sm font-bold text-white shadow-md shadow-green-900/15 transition hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50 sm:text-base"
              >
                {isConfirming ? 'Đang cập nhật...' : 'ĐẶT LẠI MẬT KHẨU'}
              </button>
            </form>
          )}
        </section>
      </div>
    </main>
  );
};

export default ForgotPasswordPage;
