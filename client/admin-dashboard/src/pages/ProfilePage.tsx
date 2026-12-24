import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import type {
  UnitResponse,
  UpdateMyProfileRequest,
  UserProfileResponse,
} from '@gps-attendance/shared';
import DashboardSidebar from '../components/DashboardSidebar';
import { unitsApi } from '../api/units.api';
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
  const {
    user,
    logout,
    updateProfile,
    requestEmailChange,
    getEmailChangeStatus,
    confirmEmailChange,
  } = useAuth();
  const [form, setForm] = useState(() => toProfileForm(user));
  const [isSaving, setIsSaving] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [hasRequestedEmailCode, setHasRequestedEmailCode] = useState(false);
  const [isRequestingEmailCode, setIsRequestingEmailCode] = useState(false);
  const [isConfirmingEmail, setIsConfirmingEmail] = useState(false);
  const [isEmailPopoverOpen, setIsEmailPopoverOpen] = useState(false);
  const [isEmailManagerOpen, setIsEmailManagerOpen] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [emailRequestError, setEmailRequestError] = useState<string | null>(
    null,
  );
  const [isLoadingEmailStatus, setIsLoadingEmailStatus] = useState(false);
  const [units, setUnits] = useState<UnitResponse[]>([]);
  const [isLoadingUnits, setIsLoadingUnits] = useState(false);
  const emailPopoverRef = useRef<HTMLDivElement>(null);
  const isStaff = user?.role === 'admin' || user?.role === 'organizer';

  // Nạp danh sách đơn vị (Unit) từ hệ thống để hiển thị trong dropdown "Khoa đang công tác"
  useEffect(() => {
    if (!isStaff) return;
    let active = true;
    setIsLoadingUnits(true);
    unitsApi
      .getAll()
      .then((data) => {
        if (active) setUnits(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (active) setUnits([]);
      })
      .finally(() => {
        if (active) setIsLoadingUnits(false);
      });
    return () => {
      active = false;
    };
  }, [isStaff]);

  const facultyOptions = useMemo(() => {
    const rootUnits = units.filter((unit) => unit.level === 0);
    const source = rootUnits.length > 0 ? rootUnits : units;
    const uniqueNames = new Map<string, string>();
    for (const unit of source) {
      const name = unit.name.trim();
      if (name && !uniqueNames.has(name)) {
        uniqueNames.set(name, name);
      }
    }
    return [...uniqueNames.values()].sort((a, b) =>
      a.localeCompare(b, 'vi'),
    );
  }, [units]);

  useEffect(() => {
    if (!isEmailPopoverOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !emailPopoverRef.current?.contains(event.target)
      ) {
        setIsEmailPopoverOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsEmailPopoverOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isEmailPopoverOpen]);

  const updateField = (field: keyof ProfileForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) return;

    const request: UpdateMyProfileRequest = {
      fullname: form.fullname.trim(),
      phone: form.phone.trim() || null,
      dateOfBirth: form.dateOfBirth || null,
      gender: form.gender.trim() || null,
      address: form.address.trim() || null,
      programName: form.programName.trim() || null,
      cohort: form.cohort.trim() || null,
      studyMode: form.studyMode.trim() || null,
      workStartDate: isStaff
        ? form.workStartDate || null
        : (user.workStartDate ?? null),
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

  const handleRequestEmailCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) return;

    try {
      setIsRequestingEmailCode(true);
      await requestEmailChange({ email: newEmail.trim() });
      setEmailCode('');
      setHasRequestedEmailCode(true);
      setPendingEmail(newEmail.trim().toLowerCase());
      setEmailRequestError(null);
      toast.success('Đã gửi mã xác minh đến email mới.');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Không gửi được mã xác minh.';
      setEmailRequestError(message);
      toast.error(message);
    } finally {
      setIsRequestingEmailCode(false);
    }
  };

  const handleConfirmEmailChange = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    if (!user) return;

    try {
      setIsConfirmingEmail(true);
      await confirmEmailChange({ code: emailCode });
      setNewEmail('');
      setEmailCode('');
      setHasRequestedEmailCode(false);
      setPendingEmail(null);
      setEmailRequestError(null);
      setIsEmailManagerOpen(false);
      toast.success('Email đã được xác minh và cập nhật.');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Không xác minh được email.';
      toast.error(message);
    } finally {
      setIsConfirmingEmail(false);
    }
  };

  const handleToggleEmailPopover = () => {
    const shouldOpen = !isEmailPopoverOpen;
    setIsEmailPopoverOpen(shouldOpen);

    if (shouldOpen && !isLoadingEmailStatus) {
      setIsLoadingEmailStatus(true);
      void getEmailChangeStatus()
        .then(({ pendingEmail: activePendingEmail }) => {
          setPendingEmail(activePendingEmail);
          if (activePendingEmail) {
            setNewEmail(activePendingEmail);
            setHasRequestedEmailCode(true);
          } else {
            setNewEmail('');
            setEmailCode('');
            setHasRequestedEmailCode(false);
          }
        })
        .catch((error: unknown) => {
          const message =
            error instanceof Error
              ? error.message
              : 'Không tải được trạng thái email.';
          toast.error(message);
        })
        .finally(() => {
          setIsLoadingEmailStatus(false);
        });
    }
  };

  const emailStatus = emailRequestError
    ? {
        label: 'Gửi mã thất bại',
        description: emailRequestError,
        className: 'bg-rose-50 text-rose-700',
      }
    : pendingEmail
      ? {
          label: 'Chờ xác minh',
          description:
            'Email đang chờ xác minh. Bạn cần xác minh địa chỉ email để hoàn tất quá trình cập nhật.',
          className: 'bg-amber-50 text-amber-800',
        }
      : user?.email
        ? user.emailVerified
          ? {
              label: 'Đã xác minh',
              description: 'Địa chỉ email hiện tại đã được xác minh.',
              className: 'bg-emerald-50 text-emerald-800',
            }
          : {
              label: 'Chưa xác minh',
              description:
                'Địa chỉ email hiện tại chưa được xác minh bằng mã gửi đến hộp thư.',
              className: 'bg-slate-100 text-slate-700',
            }
        : {
            label: 'Chưa cập nhật',
            description: 'Bạn chưa thêm địa chỉ email cho tài khoản.',
            className: 'bg-slate-100 text-slate-700',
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
          <div ref={emailPopoverRef} className="relative min-w-0">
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
                  <dd className="mt-1">
                    <button
                      type="button"
                      aria-expanded={isEmailPopoverOpen}
                      aria-controls="profile-email-popover"
                      onClick={handleToggleEmailPopover}
                      className="w-full cursor-pointer rounded-md text-left text-sm text-slate-900 transition hover:bg-slate-50 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                    >
                      <span className="block break-all px-1 py-1">
                        {user?.email || 'Chưa cập nhật'}
                      </span>
                    </button>
                  </dd>
                </div>
              </dl>
            </section>

            {isEmailPopoverOpen && (
              <section
                id="profile-email-popover"
                role="dialog"
                aria-label="Thông tin email"
                className="absolute left-0 top-full z-30 mt-3 w-full rounded-xl border border-slate-200 bg-white p-5 text-left shadow-xl sm:w-[22rem] lg:left-[calc(100%+1rem)] lg:top-6 lg:mt-0"
              >
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-base font-semibold text-slate-900">
                    Thông tin email
                  </h3>
                  <button
                    type="button"
                    onClick={() => setIsEmailPopoverOpen(false)}
                    className="rounded px-2 py-1 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    aria-label="Đóng thông tin email"
                  >
                    Đóng
                  </button>
                </div>

                <span
                  className={`mt-3 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${emailStatus.className}`}
                >
                  {emailStatus.label}
                </span>

                <div className="mt-4 space-y-3">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Địa chỉ email hiện tại
                    </p>
                    <p className="mt-1 break-all text-sm font-medium text-slate-900">
                      {user?.email || 'Chưa cập nhật'}
                    </p>
                  </div>
                  {pendingEmail && (
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                        Email đang chờ xác minh
                      </p>
                      <p className="mt-1 break-all text-sm font-medium text-slate-900">
                        {pendingEmail}
                      </p>
                    </div>
                  )}
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Trạng thái cập nhật
                    </p>
                    <p className="mt-1 text-sm leading-5 text-slate-600">
                      {isLoadingEmailStatus
                        ? 'Đang tải trạng thái...'
                        : emailStatus.description}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsEmailManagerOpen((open) => !open)}
                  className="mt-4 w-full rounded-lg border border-emerald-700 px-3 py-2 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50"
                >
                  {isEmailManagerOpen ? 'Ẩn quản lý email' : 'Quản lý email'}
                </button>

                {isEmailManagerOpen && (
                  <div className="mt-4 border-t border-slate-100 pt-4">
                    <form
                      onSubmit={(event) => void handleRequestEmailCode(event)}
                      className="space-y-3"
                    >
                      <label className="block text-sm font-medium text-slate-700">
                        Email mới
                        <input
                          type="email"
                          required
                          maxLength={254}
                          autoComplete="email"
                          value={newEmail}
                          onChange={(event) => {
                            setNewEmail(event.target.value);
                            setEmailRequestError(null);
                          }}
                          disabled={
                            (hasRequestedEmailCode && !emailRequestError) ||
                            isRequestingEmailCode
                          }
                          className={`${inputClassName} disabled:bg-slate-100`}
                        />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="submit"
                          disabled={
                            isRequestingEmailCode ||
                            isConfirmingEmail ||
                            !user ||
                            !newEmail.trim()
                          }
                          className="flex-1 rounded-lg bg-emerald-700 px-3 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isRequestingEmailCode
                            ? 'Đang gửi mã...'
                            : hasRequestedEmailCode
                              ? 'Gửi lại mã'
                              : 'Gửi mã xác minh'}
                        </button>
                        {hasRequestedEmailCode && (
                          <button
                            type="button"
                            disabled={
                              isRequestingEmailCode || isConfirmingEmail
                            }
                            onClick={() => {
                              setHasRequestedEmailCode(false);
                              setEmailCode('');
                              setNewEmail('');
                              setEmailRequestError(null);
                            }}
                            className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            Đổi email
                          </button>
                        )}
                      </div>
                    </form>

                    {hasRequestedEmailCode && (
                      <form
                        onSubmit={(event) =>
                          void handleConfirmEmailChange(event)
                        }
                        className="mt-4 space-y-3 border-t border-slate-100 pt-4"
                      >
                        <label className="block text-sm font-medium text-slate-700">
                          Mã xác minh 6 chữ số
                          <input
                            type="text"
                            required
                            minLength={6}
                            maxLength={6}
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            pattern="[0-9]{6}"
                            value={emailCode}
                            onChange={(event) =>
                              setEmailCode(
                                event.target.value
                                  .replace(/\D/g, '')
                                  .slice(0, 6),
                              )
                            }
                            className={inputClassName}
                          />
                        </label>
                        <button
                          type="submit"
                          disabled={
                            isConfirmingEmail ||
                            isRequestingEmailCode ||
                            emailCode.length !== 6
                          }
                          className="w-full rounded-lg bg-slate-900 px-3 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isConfirmingEmail
                            ? 'Đang xác minh...'
                            : 'Xác nhận email'}
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </section>
            )}
          </div>

          <form
            onSubmit={(event) => void handleSubmit(event)}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm md:p-6"
          >
            <div className="mb-5 border-b border-slate-100 pb-4">
              <h2 className="text-base font-semibold">Thông tin cá nhân</h2>
              <p className="mt-1 text-sm text-slate-500">
                Email được cập nhật riêng sau khi xác minh. Mã người dùng và vai
                trò do hệ thống quản lý.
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
                  onChange={(event) =>
                    updateField('fullname', event.target.value)
                  }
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
                  onChange={(event) =>
                    updateField('dateOfBirth', event.target.value)
                  }
                  className={inputClassName}
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                Giới tính
                <select
                  value={form.gender}
                  onChange={(event) =>
                    updateField('gender', event.target.value)
                  }
                  className={inputClassName}
                >
                  <option value="">Chọn giới tính</option>
                  {form.gender &&
                    !['Nam', 'Nữ', 'LGBT'].includes(form.gender) && (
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
                  onChange={(event) =>
                    updateField('address', event.target.value)
                  }
                  className={inputClassName}
                />
              </label>
              {isStaff ? (
                <label className="text-sm font-medium text-slate-700">
                  Khoa đang công tác
                  <select
                    value={form.programName}
                    onChange={(event) =>
                      updateField('programName', event.target.value)
                    }
                    className={inputClassName}
                  >
                    <option value="">
                      {isLoadingUnits
                        ? 'Đang tải danh sách khoa...'
                        : 'Chọn khoa đang công tác'}
                    </option>
                    {form.programName &&
                      !facultyOptions.includes(form.programName) && (
                        <option value={form.programName}>
                          {form.programName}
                        </option>
                      )}
                    {facultyOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  {!isLoadingUnits && facultyOptions.length === 0 && (
                    <span className="mt-1 block text-xs font-normal text-slate-500">
                      Chưa có dữ liệu đơn vị — nạp file Excel trong Danh sách học phần để bổ sung.
                    </span>
                  )}
                </label>
              ) : (
                <label className="text-sm font-medium text-slate-700">
                  Chương trình đào tạo
                  <input
                    maxLength={150}
                    value={form.programName}
                    onChange={(event) =>
                      updateField('programName', event.target.value)
                    }
                    className={inputClassName}
                  />
                </label>
              )}
              {isStaff ? (
                <label className="text-sm font-medium text-slate-700">
                  Năm vào công tác
                  <input
                    type="date"
                    value={form.workStartDate}
                    onChange={(event) =>
                      updateField('workStartDate', event.target.value)
                    }
                    className={inputClassName}
                  />
                </label>
              ) : (
                <label className="text-sm font-medium text-slate-700">
                  Khóa
                  <input
                    maxLength={50}
                    value={form.cohort}
                    onChange={(event) =>
                      updateField('cohort', event.target.value)
                    }
                    className={inputClassName}
                  />
                </label>
              )}
              <label className="text-sm font-medium text-slate-700 sm:col-span-2">
                Hình thức đào tạo
                <select
                  value={form.studyMode}
                  onChange={(event) =>
                    updateField('studyMode', event.target.value)
                  }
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
