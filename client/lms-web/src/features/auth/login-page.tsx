import { useState, type FormEvent } from 'react';
import {
  FiBookOpen,
  FiEye,
  FiEyeOff,
  FiLoader,
  FiLock,
  FiLogIn,
  FiMapPin,
  FiRefreshCw,
  FiUser,
} from 'react-icons/fi';
import logoUrl from '../../../../mobile-client/assets/images/logo-dlu.png';
import { useAuth } from '../../app/auth-provider';

export function LoginPage() {
  const { login } = useAuth();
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
    <main className="login-page">
      <section className="login-brand-panel">
        <div className="brand brand--light">
          <img src={logoUrl} alt="Logo Đại học Đà Lạt" />
          <div>
            <b>DLU LMS</b>
            <span>Academic Portal</span>
          </div>
        </div>
        <div className="login-brand-panel__copy">
          <p>Hệ thống học tập trực tuyến</p>
          <h1>Quản lý lớp học và điểm danh tại một nơi.</h1>
          <span>
            Không gian làm việc dành cho giảng viên và quản trị viên Trường Đại
            học Đà Lạt, tích hợp trực tiếp với hệ thống điểm danh GPS.
          </span>
          <div className="login-highlights">
            <span>
              <FiBookOpen aria-hidden="true" /> Quản lý lớp học phần
            </span>
            <span>
              <FiMapPin aria-hidden="true" /> Điểm danh GPS
            </span>
            <span>
              <FiRefreshCw aria-hidden="true" /> Đồng bộ Attendance
            </span>
          </div>
        </div>
      </section>

      <form className="login-card" onSubmit={(event) => void submit(event)}>
        <div>
          <p className="eyebrow">Đăng nhập hệ thống</p>
          <h2>Chào mừng trở lại</h2>
          <span>Sử dụng tài khoản LMS được cấp để tiếp tục.</span>
        </div>

        <label>
          Tên đăng nhập
          <div className="input-with-icon">
            <FiUser aria-hidden="true" />
            <input
              required
              autoFocus
              autoComplete="username"
              placeholder="Nhập mã giảng viên hoặc quản trị viên"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </div>
        </label>

        <label>
          Mật khẩu
          <div className="input-with-icon password-field">
            <FiLock aria-hidden="true" />
            <input
              required
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Nhập mật khẩu"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button
              type="button"
              aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              onClick={() => setShowPassword((value) => !value)}
            >
              {showPassword ? <FiEyeOff /> : <FiEye />}
            </button>
          </div>
        </label>

        {error && (
          <div className="alert alert--error" role="alert">
            {error}
          </div>
        )}

        <button
          className="button button--primary button--large"
          disabled={loading}
        >
          {loading ? (
            <>
              <FiLoader className="spin" aria-hidden="true" /> Đang đăng nhập…
            </>
          ) : (
            <>
              <FiLogIn aria-hidden="true" /> Đăng nhập
            </>
          )}
        </button>

        <div className="demo-hint">
          <span>
            Tài khoản demo: <b>gv001</b> / <b>demo123</b>
          </span>
          <button
            type="button"
            className="button button--secondary button--small"
            onClick={() => {
              setUsername('gv001');
              setPassword('demo123');
            }}
          >
            Điền nhanh
          </button>
        </div>
      </form>
    </main>
  );
}
