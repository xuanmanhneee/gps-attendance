import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import type {
  UpdateMyProfileRequest,
  UserProfileResponse,
} from '@gps-attendance/shared';
import DashboardSidebar from '../components/DashboardSidebar';
import { useAuth } from '../hooks/useAuth';

interface ProfileForm {
  fullname: string;
  phone: string;
  dateOfBirth: string;
  gender: string;
  address: string;
  programName: string;
  cohort: string;
  studyMode: string;
  workStartDate: string;
}

const ROLE_LABELS: Record<UserProfileResponse['role'], string> = {
  admin: 'Quản trị viên',
  organizer: 'Người tổ chức',
  participant: 'Người tham gia',
};

const toProfileForm = (user: UserProfileResponse | null): ProfileForm => ({
  fullname: user?.fullname ?? '',
  phone: user?.phone ?? '',
  dateOfBirth: user?.dateOfBirth?.slice(0, 10) ?? '',
  gender: user?.gender ?? '',
  address: user?.address ?? '',
  programName: user?.programName ?? '',
  cohort: user?.cohort ?? '',
  studyMode: user?.studyMode ?? '',
  workStartDate: user?.workStartDate?.slice(0, 10) ?? '',
});

const inputClassName =
  'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-emerald-700 focus:ring-2 focus:ring-emerald-100';

const ProfilePage = () => {
  const navigate = useNavigate();
  const { user, logout, updateProfile } = useAuth();
  const [form, setForm] = useState(() => toProfileForm(user));
  const [isSaving, setIsSaving] = useState(false);
  const isStaff = user?.role === 'admin' || user?.role === 'organizer';

  const updateField = (field: keyof ProfileForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) return;

    const request: UpdateMyProfileRequest = {
      fullname: form.fullname.trim(),
      email: user.email ?? null,
      phone: form.phone.trim() || null,
      dateOfBirth: form.dateOfBirth || null,
      gender: form.gender.trim() || null,
      address: form.address.trim() || null,
      programName: form.programName.trim() || null,
      cohort: form.cohort.trim() || null,
      studyMode: form.studyMode.trim() || null,
      workStartDate: isStaff
        ? form.workStartDate || null
        : user.workStartDate ?? null,
    };

    try {
      setIsSaving(true);
      await updateProfile(request);
      toast.success('Đã cập nhật hồ sơ cá nhân.');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Không cập nhật được hồ sơ.';
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  const initials =
    user?.fullname
      .trim()
      .split(/\s+/)
      .slice(-2)
      .map((part) => part.charAt(0))
      .join('')
      .toUpperCase() || 'U';

  return (
    <div className="flex h-screen bg-gray-100 font-sans text-gray-900">
      <DashboardSidebar
        user={user}
        onLogout={() => {
          void logout();
          navigate('/login', { replace: true });
        }}
      />
      <main className="min-w-0 flex-1 overflow-y-auto p-6 md:p-8">
        <header className="mb-6">
          <h1 className="text-xl font-semibold">Hồ sơ cá nhân</h1>
          <p className="mt-1 text-sm text-slate-600">
            Xem và cập nhật thông tin tài khoản đang đăng nhập.
          </p>
        </header>

        <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
          <section className="h-fit rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-700 text-2xl font-bold text-white">
              {initials}
            </div>
            <h2 className="mt-4 text-lg font-semibold text-slate-900">
              {user?.fullname || 'Người dùng'}
            </h2>
            <p className="mt-1 text-sm font-medium text-emerald-800">
              {user ? ROLE_LABELS[user.role] : ''}
            </p>
            <dl className="mt-6 space-y-4 border-t border-slate-100 pt-4 text-left">
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Mã người dùng
                </dt>
                <dd className="mt-1 font-mono text-sm text-slate-900">
                  {user?.code || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Email
                </dt>
                <dd className="mt-1 break-all text-sm text-slate-900">
                  {user?.email || 'Chưa cập nhật'}
                </dd>
              </div>
            </dl>
          </section>

          <form
            onSubmit={(event) => void handleSubmit(event)}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:p-6"
          >
            <div className="mb-5 border-b border-slate-100 pb-4">
              <h2 className="text-base font-semibold">Thông tin cá nhân</h2>
              <p className="mt-1 text-sm text-slate-500">
                Email, mã người dùng và vai trò do hệ thống quản lý; liên hệ quản trị viên nếu cần thay đổi.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                Họ và tên
                <input
                  required
                  minLength={2}
                  maxLength={150}
                  autoComplete="name"
                  value={form.fullname}
                  onChange={(event) => updateField('fullname', event.target.value)}
                  className={inputClassName}
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Số điện thoại
                <input
                  type="tel"
                  maxLength={30}
                  autoComplete="tel"
                  value={form.phone}
                  onChange={(event) => updateField('phone', event.target.value)}
                  className={inputClassName}
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Ngày sinh
                <input
                  type="date"
                  value={form.dateOfBirth}
                  onChange={(event) => updateField('dateOfBirth', event.target.value)}
                  className={inputClassName}
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Giới tính
                <select
                  value={form.gender}
                  onChange={(event) => updateField('gender', event.target.value)}
                  className={inputClassName}
                >
                  <option value="">Chọn giới tính</option>
                  {form.gender && !['Nam', 'Nữ', 'LGBT'].includes(form.gender) && (
                    <option value={form.gender}>{form.gender}</option>
                  )}
                  <option value="Nam">Nam</option>
                  <option value="Nữ">Nữ</option>
                  <option value="LGBT">LGBT</option>
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                Địa chỉ
                <input
                  maxLength={255}
                  autoComplete="street-address"
                  value={form.address}
                  onChange={(event) => updateField('address', event.target.value)}
                  className={inputClassName}
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Chương trình đào tạo
                <input
                  maxLength={150}
                  value={form.programName}
                  onChange={(event) => updateField('programName', event.target.value)}
                  className={inputClassName}
                />
              </label>
              {isStaff ? (
                <label className="text-sm font-medium text-slate-700">
                  Năm vào công tác
                  <input
                    type="date"
                    value={form.workStartDate}
                    onChange={(event) => updateField('workStartDate', event.target.value)}
                    className={inputClassName}
                  />
                </label>
              ) : (
                <label className="text-sm font-medium text-slate-700">
                  Khóa
                  <input
                    maxLength={50}
                    value={form.cohort}
                    onChange={(event) => updateField('cohort', event.target.value)}
                    className={inputClassName}
                  />
                </label>
              )}
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                Hình thức đào tạo
                <select
                  value={form.studyMode}
                  onChange={(event) => updateField('studyMode', event.target.value)}
                  className={inputClassName}
                >
                  <option value="">Chọn hình thức đào tạo</option>
                  {form.studyMode &&
                    !['Chính Quy', 'Không chính quy', 'Hợp đồng'].includes(
                      form.studyMode,
                    ) && (
                      <option value={form.studyMode}>{form.studyMode}</option>
                    )}
                  <option value="Chính Quy">Chính Quy</option>
                  <option value="Không chính quy">Không chính quy</option>
                  <option value="Hợp đồng">Hợp đồng</option>
                </select>
              </label>
            </div>

            <div className="mt-6 flex flex-wrap justify-end gap-3 border-t border-slate-100 pt-5">
              <button
                type="button"
                onClick={() => setForm(toProfileForm(user))}
                disabled={isSaving}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Hoàn tác
              </button>
              <button
                type="submit"
                disabled={isSaving || !user}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSaving ? 'Đang lưu...' : 'Lưu thay đổi'}
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
};

export default ProfilePage;
