import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { authApi } from '../api/auth.api';
import { useAuth } from '../hooks/useAuth';

const ChangePasswordPage = () => {
  const navigate = useNavigate();
  const { reloadUser, logout } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (newPassword.length < 12) {
      setError('Mật khẩu mới cần có ít nhất 12 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }

    setIsSubmitting(true);
    try {
      await authApi.changePassword({ currentPassword, newPassword });
      await reloadUser();
      toast.success('Đã đổi mật khẩu. Bạn có thể tiếp tục sử dụng hệ thống.');
      navigate('/dashboard', { replace: true });
    } catch (submitError) {
      const message =
        submitError instanceof Error
          ? submitError.message
          : 'Không đổi được mật khẩu. Vui lòng thử lại.';
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <header>
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
            Bảo vệ tài khoản
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-950">
            Đổi mật khẩu lần đầu
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Tài khoản đang sử dụng mật khẩu tạm. Hãy đổi mật khẩu để tiếp tục.
          </p>
        </header>

        <label className="block text-sm font-medium text-slate-700">
          Mật khẩu hiện tại
          <input
            type="password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-slate-300 px-3"
          />
        </label>

        <label className="block text-sm font-medium text-slate-700">
          Mật khẩu mới
          <input
            type="password"
            autoComplete="new-password"
            minLength={12}
            required
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-slate-300 px-3"
          />
          <span className="mt-1 block text-xs text-slate-500">
            Tối thiểu 12 ký tự.
          </span>
        </label>

        <label className="block text-sm font-medium text-slate-700">
          Nhập lại mật khẩu mới
          <input
            type="password"
            autoComplete="new-password"
            minLength={12}
            required
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-slate-300 px-3"
          />
        </label>

        {error && (
          <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => void logout().then(() => navigate('/login', { replace: true }))}
            className="text-sm font-semibold text-slate-600 underline"
          >
            Đăng xuất
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="h-11 rounded-lg bg-emerald-700 px-5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60"
          >
            {isSubmitting ? 'Đang cập nhật…' : 'Đổi mật khẩu'}
          </button>
        </div>
      </form>
    </main>
  );
};

export default ChangePasswordPage;
