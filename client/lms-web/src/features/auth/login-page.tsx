import { useState, type FormEvent } from 'react';
import { FiEye, FiEyeOff, FiLogIn, FiMoon, FiSun } from 'react-icons/fi';
import logoUrl from '../../../../mobile-client/assets/images/logo-dlu.png';
import { useAuth } from '../../app/auth-provider';
import { useTheme } from '../../context/theme-context';

export function LoginPage() {
  const { login } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [username, setUsername] = useState('gv001');
  const [password, setPassword] = useState('demo123');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      await login(username, password);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Không thể đăng nhập',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative flex min-h-screen w-full flex-col justify-center bg-white dark:bg-gray-900 lg:flex-row">
      {/* Left: Sign-in Form (TailAdmin AuthLayout) */}
      <div className="flex flex-1 flex-col justify-center px-6 py-12 sm:px-10 lg:w-1/2">
        <div className="mx-auto w-full max-w-md">
          {/* Mobile brand */}
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 p-1.5 dark:bg-brand-500/15">
              <img
                src={logoUrl}
                alt="Logo Đại học Đà Lạt"
                className="h-full w-full object-contain"
              />
            </div>
            <div>
              <b className="block text-base font-bold text-gray-900 dark:text-white">
                DLU LMS
              </b>
              <span className="block text-xs text-gray-500 dark:text-gray-400">
                Academic Portal
              </span>
            </div>
          </div>

          <div className="mb-8">
            <p className="eyebrow">Đăng nhập hệ thống</p>
            <h1 className="text-2xl font-semibold text-gray-800 sm:text-3xl dark:text-white/90">
              Chào mừng trở lại
            </h1>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              Sử dụng tài khoản LMS được cấp để truy cập cổng học vụ và điểm danh GPS.
            </p>
          </div>

          <form
            className="space-y-5"
            onSubmit={(event) => void submit(event)}
          >
            <div className="field">
              <label htmlFor="lms-username">
                Tên đăng nhập <span className="text-error-500">*</span>
              </label>
              <input
                id="lms-username"
                required
                autoFocus
                autoComplete="username"
                placeholder="VD: gv001"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="lms-password">
                Mật khẩu <span className="text-error-500">*</span>
              </label>
              <div className="relative">
                <input
                  id="lms-password"
                  required
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Nhập mật khẩu"
                  className="pr-11"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                >
                  {showPassword ? (
                    <FiEyeOff className="h-4 w-4" />
                  ) : (
                    <FiEye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div className="alert alert--error" role="alert">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="button button--primary button--large"
              disabled={loading}
            >
              {loading ? (
                'Đang đăng nhập…'
              ) : (
                <>
                  <FiLogIn className="h-4 w-4" /> Đăng nhập
                </>
              )}
            </button>

            <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-xs text-gray-500 dark:border-gray-800 dark:bg-white/[0.03] dark:text-gray-400">
              Tài khoản demo:{' '}
              <button
                type="button"
                className="font-semibold text-brand-500 hover:underline"
                onClick={() => {
                  setUsername('gv001');
                  setPassword('demo123');
                }}
              >
                gv001 / demo123
              </button>
              {' · '}
              <button
                type="button"
                className="font-semibold text-brand-500 hover:underline"
                onClick={() => {
                  setUsername('admin');
                  setPassword('demo123');
                }}
              >
                admin / demo123
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Right: TailAdmin Dark Brand Panel */}
      <section className="relative hidden flex-1 items-center justify-center overflow-hidden bg-brand-950 p-12 text-white lg:flex lg:w-1/2 dark:bg-white/5">
        {/* Subtle decorative grid */}
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.12) 1px, transparent 1px)',
            backgroundSize: '40px 40px',
          }}
          aria-hidden="true"
        />
        <div className="relative z-10 max-w-md text-center">
          <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-2xl bg-white/10 p-3 backdrop-blur-xs border border-white/15">
            <img
              src={logoUrl}
              alt="Logo Đại học Đà Lạt"
              className="h-full w-full object-contain"
            />
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-300">
            Trường Đại học Đà Lạt
          </p>
          <h2 className="mt-3 text-3xl font-bold tracking-tight text-white">
            DLU LMS Academic Portal
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-gray-300">
            Quản lý lớp học phần, thời khóa biểu, điểm chuyên cần và đồng bộ phiên điểm danh GPS tại một không gian làm việc thống nhất.
          </p>
        </div>
      </section>

      {/* Bottom-right Theme Toggle (TailAdmin signature) */}
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={theme === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'}
        className="fixed right-6 bottom-6 z-50 inline-flex h-12 w-12 items-center justify-center rounded-full bg-brand-500 text-white shadow-theme-lg hover:bg-brand-600 transition-colors"
      >
        {theme === 'dark' ? (
          <FiSun className="h-5 w-5" />
        ) : (
          <FiMoon className="h-5 w-5" />
        )}
      </button>
    </main>
  );
}
