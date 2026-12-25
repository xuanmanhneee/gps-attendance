import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  MdAccountTree,
  MdAdd,
  MdCheck,
  MdChevronLeft,
  MdChevronRight,
  MdContentCopy,
  MdEdit,
  MdExpandMore,
  MdKey,
  MdSearch,
  MdVisibility,
} from 'react-icons/md';
import { toast } from 'react-toastify';
import type { UnitResponse } from '@gps-attendance/shared';
import { accountsApi } from '../api/accounts.api';
import type {
  AccountStatus,
  CreateManagedAccountRequest,
  ManagedAccountDetails,
  ManagedAccount,
  ManagedRole,
  UpdateManagedAccountRequest,
} from '../api/accounts.api';
import { unitsApi } from '../api/units.api';
import DashboardSidebar from '../components/DashboardSidebar';
import { useAuth } from '../hooks/useAuth';

const roleLabels: Record<ManagedAccount['user']['role'], string> = {
  admin: 'Quản trị viên',
  organizer: 'Người tổ chức',
  participant: 'Người tham gia',
};

const statusLabels: Record<AccountStatus, string> = {
  active: 'Đang hoạt động',
  locked: 'Đã khóa',
  disabled: 'Đã vô hiệu hóa',
};

const statusStyles: Record<AccountStatus, string> = {
  active: 'bg-emerald-100 text-emerald-800',
  locked: 'bg-amber-100 text-amber-800',
  disabled: 'bg-rose-100 text-rose-800',
};

const roleStyles: Record<ManagedAccount['user']['role'], string> = {
  admin: 'bg-violet-100 text-violet-800',
  organizer: 'bg-blue-100 text-blue-800',
  participant: 'bg-slate-100 text-slate-700',
};

type AccountRoleFilter = 'all' | ManagedRole | 'admin';
type AccountStatusFilter = 'current' | 'all' | AccountStatus;

const initialForm = (): CreateManagedAccountRequest => ({
  code: '',
  fullname: '',
  role: 'participant',
  unitId: 0,
  username: '',
  password: '',
});

const initialEditForm = (
  account: ManagedAccount,
): UpdateManagedAccountRequest => ({
  fullname: account.user.fullname,
  email: account.user.email,
  unitId: account.user.unitId,
  cohort: account.user.cohort,
  academicYear: account.user.academicYear ?? '',
  homeroomClass: account.user.homeroomClass,
  studyMode: account.user.studyMode ?? '',
  username: account.username,
});

const UsersPage = () => {
  const { user, logout } = useAuth();
  const [accounts, setAccounts] = useState<ManagedAccount[]>([]);
  const [units, setUnits] = useState<UnitResponse[]>([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<AccountRoleFilter>('all');
  const [statusFilter, setStatusFilter] =
    useState<AccountStatusFilter>('current');
  const [unitClassFilter, setUnitClassFilter] = useState('all');
  const [isUnitClassFilterOpen, setIsUnitClassFilterOpen] = useState(false);
  const unitClassFilterRef = useRef<HTMLDivElement>(null);
  const unitClassFilterTriggerRef = useRef<HTMLButtonElement>(null);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [form, setForm] = useState<CreateManagedAccountRequest>(initialForm);
  const [editingAccount, setEditingAccount] = useState<ManagedAccount | null>(null);
  const [editForm, setEditForm] = useState<UpdateManagedAccountRequest>({});
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [statusTarget, setStatusTarget] = useState<{
    account: ManagedAccount;
    status: 'locked' | 'disabled';
  } | null>(null);
  const [statusNote, setStatusNote] = useState('');
  const [temporaryPassword, setTemporaryPassword] = useState<string | null>(null);
  const [detailsAccount, setDetailsAccount] = useState<ManagedAccount | null>(null);
  const [details, setDetails] = useState<ManagedAccountDetails | null>(null);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);

  const loadAccounts = async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      setAccounts(await accountsApi.list());
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Không tải được tài khoản.';
      setLoadError(message);
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadAccounts();
    void unitsApi
      .getAll(true)
      .then(setUnits)
      .catch((error: unknown) => {
        console.error('Không tải được danh sách đơn vị:', error);
        toast.error('Không tải được danh sách đơn vị để tạo tài khoản.');
      });
  }, []);

  const descendantUnitIdsById = useMemo(() => {
    const childrenByParent = new Map<number, number[]>();
    units.forEach((unit) => {
      if (unit.parentId === null) return;
      const list = childrenByParent.get(unit.parentId) ?? [];
      list.push(unit.id);
      childrenByParent.set(unit.parentId, list);
    });
    const collect = (rootId: number): Set<number> => {
      const result = new Set<number>([rootId]);
      const stack = [rootId];
      while (stack.length > 0) {
        const current = stack.pop()!;
        for (const childId of childrenByParent.get(current) ?? []) {
          if (!result.has(childId)) {
            result.add(childId);
            stack.push(childId);
          }
        }
      }
      return result;
    };
    return new Map(units.map((unit) => [unit.id, collect(unit.id)]));
  }, [units]);

  const filteredAccounts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('vi');
    return accounts.filter((account) => {
      const matchesSearch =
        !query ||
        [
          account.username,
          account.user.code,
          account.user.fullname,
          account.user.email ?? '',
        ].some((value) => value.toLocaleLowerCase('vi').includes(query));
      const matchesRole =
        roleFilter === 'all' || account.user.role === roleFilter;
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'current'
          ? account.status !== 'disabled'
          : account.status === statusFilter);
      const matchesUnitClass =
        unitClassFilter === 'all' ||
        (unitClassFilter.startsWith('unit:')
          ? (() => {
              const targetUnitId = Number(unitClassFilter.slice(5));
              if (account.user.unitId === null) return false;
              const matchedIds = descendantUnitIdsById.get(targetUnitId);
              return matchedIds
                ? matchedIds.has(account.user.unitId)
                : account.user.unitId === targetUnitId;
            })()
          : unitClassFilter.startsWith('class:')
            ? [
                account.user.cohort,
                ...(account.user.homeroomClass ?? '').split(';'),
              ].some((value) => value?.trim() === unitClassFilter.slice(6))
            : false);
      return matchesSearch && matchesRole && matchesStatus && matchesUnitClass;
    });
  }, [
    accounts,
    descendantUnitIdsById,
    roleFilter,
    search,
    statusFilter,
    unitClassFilter,
  ]);

  const stats = useMemo(
    () => ({
      total: accounts.length,
      active: accounts.filter((account) => account.status === 'active').length,
      unavailable: accounts.filter((account) => account.status !== 'active').length,
      mustChange: accounts.filter((account) => account.mustChangePassword).length,
    }),
    [accounts],
  );
  const unitClassOptions = useMemo(() => {
    const unitById = new Map(units.map((unit) => [unit.id, unit]));
    const activeUnitIds = new Set<number>();
    const unitNameKeys = new Set<string>();
    const classes = new Set<string>();

    // Gom cả đơn vị cha của các lớp đang có người dùng để dropdown hiển thị đúng cây.
    const includeWithAncestors = (unitId: number) => {
      let currentId: number | null = unitId;
      while (currentId !== null && !activeUnitIds.has(currentId)) {
        activeUnitIds.add(currentId);
        currentId = unitById.get(currentId)?.parentId ?? null;
      }
    };

    accounts.forEach(({ user: accountUser }) => {
      if (accountUser.unitId !== null) {
        includeWithAncestors(accountUser.unitId);
      }
      // Chỉ lấy lớp hành chính từ sinh viên và lớp chủ nhiệm từ giảng viên.
      if (accountUser.role === 'participant' && accountUser.cohort?.trim()) {
        classes.add(accountUser.cohort.trim());
      }
      if (accountUser.role === 'organizer' && accountUser.homeroomClass) {
        accountUser.homeroomClass.split(';').forEach((value) => {
          if (value.trim()) classes.add(value.trim());
        });
      }
    });

    units.forEach((unit) => {
      if (activeUnitIds.has(unit.id)) {
        unitNameKeys.add(unit.name.trim().toUpperCase());
      }
    });

    // Dựng danh sách đơn vị theo cây (cha trước, con thụt lề sau).
    const orderedUnits: Array<{ id: number; label: string; depth: number }> = [];
    const childrenByParent = new Map<number | null, typeof units>();
    units
      .filter((unit) => activeUnitIds.has(unit.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
      .forEach((unit) => {
        const parentKey =
          unit.parentId !== null && activeUnitIds.has(unit.parentId)
            ? unit.parentId
            : null;
        const list = childrenByParent.get(parentKey) ?? [];
        list.push(unit);
        childrenByParent.set(parentKey, list);
      });

    const visit = (parentId: number | null, depth: number) => {
      for (const unit of childrenByParent.get(parentId) ?? []) {
        orderedUnits.push({
          id: unit.id,
          label: unit.name,
          depth,
        });
        visit(unit.id, depth + 1);
      }
    };
    visit(null, 0);

    // Ẩn các lớp đã tồn tại như một Unit trong cây để tránh hiện trùng 2 nơi.
    const uniqueClasses = [...classes]
      .filter((className) => !unitNameKeys.has(className.toUpperCase()))
      .sort((a, b) => a.localeCompare(b, 'vi'));

    return {
      units: orderedUnits,
      classes: uniqueClasses,
    };
  }, [accounts, units]);
  const selectedUnitClassLabel =
    unitClassFilter === 'all'
      ? 'Tất cả đơn vị / lớp'
      : unitClassFilter.startsWith('unit:')
        ? (unitClassOptions.units.find(
            (unit) => `unit:${unit.id}` === unitClassFilter,
          )?.label ?? 'Đơn vị đã chọn')
        : unitClassFilter.slice('class:'.length);
  const pageSize = 10;
  const pageCount = Math.max(1, Math.ceil(filteredAccounts.length / pageSize));
  const visibleAccounts = filteredAccounts.slice(
    (page - 1) * pageSize,
    page * pageSize,
  );

  useEffect(() => {
    setPage(1);
  }, [roleFilter, search, statusFilter, unitClassFilter]);

  useEffect(() => {
    if (!isUnitClassFilterOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !unitClassFilterRef.current?.contains(event.target)
      ) {
        setIsUnitClassFilterOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsUnitClassFilterOpen(false);
        unitClassFilterTriggerRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isUnitClassFilterOpen]);

  const handleStatusChange = async (
    account: ManagedAccount,
    nextStatus: AccountStatus,
    note?: string,
  ) => {
    if (account.status === nextStatus || updatingId !== null) return;
    if (
      nextStatus === 'active' &&
      !window.confirm(`Mở khóa tài khoản ${account.username}?`)
    ) return;

    setUpdatingId(account.id);
    try {
      const updated = await accountsApi.updateStatus(account.id, nextStatus, note);
      setAccounts((current) =>
        current.map((item) =>
          item.id === account.id
            ? {
                ...item,
                status: updated.status,
                mustChangePassword: updated.mustChangePassword,
                updatedAt: updated.updatedAt,
              }
            : item,
        ),
      );
      toast.success(`Đã cập nhật trạng thái ${account.username}.`);
      setStatusTarget(null);
      setStatusNote('');
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Không cập nhật được trạng thái tài khoản.',
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const openDetails = async (account: ManagedAccount) => {
    setDetailsAccount(account);
    setDetails(null);
    setIsLoadingDetails(true);
    try {
      setDetails(await accountsApi.getDetails(account.id));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Không tải được chi tiết tài khoản.',
      );
    } finally {
      setIsLoadingDetails(false);
    }
  };

  const handleResetPassword = async (account: ManagedAccount) => {
    if (!window.confirm(`Cấp mật khẩu tạm mới cho ${account.username}?`)) return;
    try {
      const result = await accountsApi.resetPassword(account.id);
      setAccounts((current) =>
        current.map((item) =>
          item.id === account.id
            ? { ...item, mustChangePassword: true, updatedAt: result.account.updatedAt }
            : item,
        ),
      );
      setTemporaryPassword(result.temporaryPassword);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không đặt lại được mật khẩu.');
    }
  };

  const handleEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingAccount) return;
    setIsSavingEdit(true);
    try {
      const updated = await accountsApi.update(editingAccount.id, {
        ...editForm,
        fullname: editForm.fullname?.trim(),
        email: editForm.email?.trim() || null,
        username: editForm.username?.trim(),
        cohort: editForm.cohort?.trim() || null,
        academicYear: editForm.academicYear?.trim() || null,
        homeroomClass: editForm.homeroomClass?.trim() || null,
        studyMode: editForm.studyMode?.trim() || null,
      });
      setAccounts((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setEditingAccount(null);
      toast.success(`Đã cập nhật hồ sơ ${updated.username}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không cập nhật được hồ sơ.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    if (!detailsAccount) return;
    setRevokingSessionId(sessionId);
    try {
      await accountsApi.revokeSession(detailsAccount.id, sessionId);
      setDetails(await accountsApi.getDetails(detailsAccount.id));
      toast.success('Đã thu hồi phiên đăng nhập.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Không thu hồi được phiên.');
    } finally {
      setRevokingSessionId(null);
    }
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const payload = {
      ...form,
      code: form.code.trim(),
      fullname: form.fullname.trim(),
      username: form.username.trim(),
    };
    if (
      !payload.code ||
      !payload.fullname ||
      !payload.username ||
      !Number.isInteger(payload.unitId) ||
      payload.unitId < 1 ||
      payload.password.length < 6
    ) {
      toast.error('Vui lòng kiểm tra các trường bắt buộc và mật khẩu (tối thiểu 6 ký tự).');
      return;
    }

    setIsCreating(true);
    try {
      const created = await accountsApi.create(payload);
      setAccounts((current) => [
        {
          ...created.account,
          user: {
            ...created.user,
            unitName:
              units.find((unit) => unit.id === created.user.unitId)?.name ?? null,
            cohort: created.user.cohort ?? null,
            homeroomClass: created.user.homeroomClass ?? null,
          },
        },
        ...current,
      ]);
      setForm(initialForm());
      setIsCreateOpen(false);
      toast.success(`Đã tạo tài khoản ${created.account.username}.`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Không tạo được tài khoản.',
      );
    } finally {
      setIsCreating(false);
    }
  };

  const closeCreateForm = () => {
    if (isCreating) return;
    setIsCreateOpen(false);
    setForm(initialForm());
  };

  return (
    <div className="flex h-screen bg-[#f6faf7] text-slate-900">
      <DashboardSidebar user={user} onLogout={logout} />
      <main className="min-w-0 flex-1 overflow-y-auto p-5 md:p-8">
        <div className="mx-auto max-w-7xl">
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div>
              <h1 className="text-2xl font-bold">Quản lý tài khoản</h1>
              <p className="mt-1 text-sm text-slate-600">
                Tạo tài khoản, cập nhật hồ sơ, đặt lại mật khẩu và quản lý trạng thái đăng nhập.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setForm({ ...initialForm(), unitId: units[0]?.id ?? 0 });
                  setIsCreateOpen(true);
                }}
                disabled={units.length === 0}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                <MdAdd aria-hidden="true" />
                Tạo tài khoản
              </button>
            </div>
          </header>

          <section className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['Tổng tài khoản', stats.total, 'Người dùng hệ thống', 'text-slate-900'],
              ['Đang hoạt động', stats.active, 'Trạng thái đăng nhập cho phép', 'text-emerald-700'],
              ['Đã khóa / vô hiệu hóa', stats.unavailable, 'Không thể đăng nhập', 'text-rose-700'],
              ['Chờ đổi mật khẩu', stats.mustChange, 'Yêu cầu đổi lần đầu', 'text-amber-700'],
            ].map(([label, value, caption, color]) => (
              <article
                key={String(label)}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {label}
                </p>
                <p className={`mt-1 text-2xl font-bold ${color}`}>{value}</p>
                <p className="mt-1 text-xs text-slate-500">{caption}</p>
              </article>
            ))}
          </section>

          <section className="mt-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="grid gap-3 lg:grid-cols-[minmax(220px,1fr)_210px_170px_190px]">
              <label className="relative block">
                <MdSearch
                  aria-hidden="true"
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Tìm username, mã, họ tên, email..."
                  aria-label="Tìm kiếm tài khoản"
                  className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500"
                />
              </label>
              <div className="relative min-w-0" ref={unitClassFilterRef}>
                <button
                  ref={unitClassFilterTriggerRef}
                  type="button"
                  aria-label={`Lọc đơn vị hoặc lớp: ${selectedUnitClassLabel}`}
                  aria-expanded={isUnitClassFilterOpen}
                  aria-controls="unit-class-filter-options"
                  onClick={() =>
                    setIsUnitClassFilterOpen((isOpen) => !isOpen)
                  }
                  className="flex h-10 w-full items-center gap-2 rounded-lg border border-line bg-surface px-3 text-left text-sm text-ink outline-none transition hover:border-accent focus:border-accent-strong focus:ring-2 focus:ring-accent-soft"
                >
                  <MdAccountTree
                    aria-hidden="true"
                    className="shrink-0 text-accent"
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {selectedUnitClassLabel}
                  </span>
                  <MdExpandMore
                    aria-hidden="true"
                    className={`shrink-0 text-muted transition-transform ${
                      isUnitClassFilterOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isUnitClassFilterOpen && (
                  <div
                    id="unit-class-filter-options"
                    role="group"
                    aria-label="Chọn đơn vị hoặc lớp"
                    className="absolute left-0 top-full z-30 mt-2 max-h-80 w-full min-w-64 overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-xl"
                  >
                    <button
                      type="button"
                      aria-pressed={unitClassFilter === 'all'}
                      onClick={() => {
                        setUnitClassFilter('all');
                        setIsUnitClassFilterOpen(false);
                        unitClassFilterTriggerRef.current?.focus();
                      }}
                      className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition ${
                        unitClassFilter === 'all'
                          ? 'bg-accent-soft font-semibold text-accent-strong'
                          : 'text-ink hover:bg-surface-subtle'
                      }`}
                    >
                      <span>Tất cả đơn vị / lớp</span>
                      {unitClassFilter === 'all' && (
                        <MdCheck aria-hidden="true" className="shrink-0 text-accent" />
                      )}
                    </button>

                    {unitClassOptions.units.length > 0 && (
                      <div className="mt-1 border-t border-line pt-1">
                        <p className="px-3 py-2 text-xs font-semibold text-muted">
                          Đơn vị theo cấp
                        </p>
                        {unitClassOptions.units.map((unit) => {
                          const value = `unit:${unit.id}`;
                          const isSelected = unitClassFilter === value;
                          return (
                            <button
                              key={value}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => {
                                setUnitClassFilter(value);
                                setIsUnitClassFilterOpen(false);
                                unitClassFilterTriggerRef.current?.focus();
                              }}
                              style={{ paddingLeft: `${12 + unit.depth * 20}px` }}
                              className={`flex w-full items-center justify-between gap-3 rounded-lg py-2 text-left text-sm transition ${
                                isSelected
                                  ? 'bg-accent-soft font-semibold text-accent-strong'
                                  : 'text-ink hover:bg-surface-subtle'
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                {unit.depth > 0 ? (
                                  <span aria-hidden="true" className="text-muted-soft">
                                    ↳
                                  </span>
                                ) : (
                                  <MdAccountTree
                                    aria-hidden="true"
                                    className="shrink-0 text-muted-soft"
                                  />
                                )}
                                <span className="truncate">{unit.label}</span>
                              </span>
                              {isSelected && (
                                <MdCheck
                                  aria-hidden="true"
                                  className="mr-3 shrink-0 text-accent"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {unitClassOptions.classes.length > 0 && (
                      <div className="mt-1 border-t border-line pt-1">
                        <p className="px-3 py-2 text-xs font-semibold text-muted">
                          Lớp hành chính khác
                        </p>
                        {unitClassOptions.classes.map((className) => {
                          const value = `class:${className}`;
                          const isSelected = unitClassFilter === value;
                          return (
                            <button
                              key={value}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => {
                                setUnitClassFilter(value);
                                setIsUnitClassFilterOpen(false);
                                unitClassFilterTriggerRef.current?.focus();
                              }}
                              className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition ${
                                isSelected
                                  ? 'bg-accent-soft font-semibold text-accent-strong'
                                  : 'text-ink hover:bg-surface-subtle'
                              }`}
                            >
                              <span className="truncate">{className}</span>
                              {isSelected && (
                                <MdCheck
                                  aria-hidden="true"
                                  className="shrink-0 text-accent"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
              <select
                value={roleFilter}
                onChange={(event) =>
                  setRoleFilter(event.target.value as AccountRoleFilter)
                }
                aria-label="Lọc theo vai trò"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="all">Tất cả vai trò</option>
                <option value="admin">Quản trị viên</option>
                <option value="organizer">Người tổ chức</option>
                <option value="participant">Người tham gia</option>
              </select>
              <select
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(event.target.value as AccountStatusFilter)
                }
                aria-label="Lọc theo trạng thái"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="current">Đang hoạt động / bị khóa</option>
                <option value="all">Tất cả trạng thái</option>
                <option value="active">Đang hoạt động</option>
                <option value="locked">Đã khóa</option>
                <option value="disabled">Đã vô hiệu hóa</option>
              </select>
            </div>
            <div className="mt-3 flex justify-end text-xs text-slate-500">
              Đang hiển thị {filteredAccounts.length} / {accounts.length} tài khoản
            </div>

            {isLoading ? (
              <p className="py-12 text-center text-sm text-slate-500">
                Đang tải tài khoản…
              </p>
            ) : loadError ? (
              <div className="py-10 text-center">
                <p role="alert" className="text-sm text-rose-700">
                  {loadError}
                </p>
                <button
                  type="button"
                  onClick={() => void loadAccounts()}
                  className="mt-3 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"
                >
                  Thử lại
                </button>
              </div>
            ) : filteredAccounts.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500">
                {accounts.length === 0
                  ? 'Chưa có tài khoản để hiển thị.'
                  : 'Không tìm thấy tài khoản phù hợp.'}
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <div className="max-h-[calc(100vh-390px)] min-h-[260px] overflow-y-auto">
                <table className="w-full min-w-[1050px] border-collapse text-left text-sm">
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <th className="px-3 py-3">Người dùng</th>
                      <th className="px-3 py-3">Tài khoản &amp; đơn vị</th>
                      <th className="px-3 py-3">Vai trò</th>
                      <th className="px-3 py-3">Trạng thái</th>
                      <th className="px-3 py-3">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleAccounts.map((account) => {
                      const isOwnAccount =
                        account.user.role === 'admin' &&
                        account.user.code === user?.code;
                      return (
                        <tr key={account.id} className="align-top hover:bg-slate-50">
                          <td className="px-3 py-3">
                            <p className="font-semibold">{account.user.fullname}</p>
                            <p className="font-mono text-xs text-slate-500">
                              {account.user.code}
                            </p>
                            <p className="text-xs text-slate-500">
                              {account.user.email ?? 'Chưa có email'}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-mono">{account.username}</p>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {account.user.unitName && (
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                                  {account.user.unitName}
                                </span>
                              )}
                              {(account.user.cohort || account.user.homeroomClass) && (
                                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] text-blue-700">
                                  {account.user.cohort || account.user.homeroomClass}
                                </span>
                              )}
                              {isOwnAccount && (
                                <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-semibold text-violet-800">
                                  Tài khoản hiện tại
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${roleStyles[account.user.role]}`}>
                              {roleLabels[account.user.role]}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyles[account.status]}`}
                            >
                              {statusLabels[account.status]}
                            </span>
                            {account.mustChangePassword ? (
                              <span className="mt-1 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                Cần đổi mật khẩu
                              </span>
                            ) : null}
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isOwnAccount || updatingId !== null}
                                onClick={() => {
                                  setEditingAccount(account);
                                  setEditForm(initialEditForm(account));
                                }}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1.5 text-xs font-semibold hover:bg-slate-50 disabled:opacity-40"
                              >
                                <MdEdit aria-hidden="true" /> Sửa
                              </button>
                              <button
                                type="button"
                                disabled={isOwnAccount || updatingId !== null}
                                onClick={() => void handleResetPassword(account)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1.5 text-xs font-semibold hover:bg-slate-50 disabled:opacity-40"
                              >
                                <MdKey aria-hidden="true" /> Đặt lại MK
                              </button>
                              <button
                                type="button"
                                disabled={isOwnAccount}
                                onClick={() => void openDetails(account)}
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-40"
                              >
                                <MdVisibility aria-hidden="true" /> Chi tiết
                              </button>
                              <select
                                value={account.status}
                                disabled={updatingId !== null || isOwnAccount}
                                title={isOwnAccount ? 'Không thể sửa trạng thái tài khoản hiện tại.' : undefined}
                                onChange={(event) => {
                                  const nextStatus = event.target.value as AccountStatus;
                                  if (nextStatus === 'active') {
                                    void handleStatusChange(account, nextStatus);
                                  } else {
                                    setStatusNote('');
                                    setStatusTarget({ account, status: nextStatus });
                                  }
                                }}
                                aria-label={`Thao tác trạng thái ${account.username}`}
                                className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:opacity-40"
                              >
                                <option value="active">Đang hoạt động</option>
                                <option value="locked">Khóa</option>
                                <option value="disabled">Vô hiệu hóa</option>
                              </select>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
                  <p className="text-xs text-slate-500">
                    Trang {page} / {pageCount} · {filteredAccounts.length} tài khoản phù hợp
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((current) => Math.max(1, current - 1))}
                      className="rounded-md border border-slate-300 p-1.5 disabled:opacity-40"
                      aria-label="Trang trước"
                    >
                      <MdChevronLeft />
                    </button>
                    <button
                      type="button"
                      disabled={page >= pageCount}
                      onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                      className="rounded-md border border-slate-300 p-1.5 disabled:opacity-40"
                      aria-label="Trang sau"
                    >
                      <MdChevronRight />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </main>

      {isCreateOpen && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeCreateForm();
          }}
        >
          <form
            onSubmit={(event) => void handleCreate(event)}
            className="w-full max-w-xl rounded-xl bg-white p-5 shadow-xl"
            aria-labelledby="create-account-title"
          >
            <h2 id="create-account-title" className="text-lg font-bold">
              Tạo tài khoản người dùng
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Không thể tạo tài khoản admin từ dashboard.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">
                Mã người dùng
                <input
                  required
                  maxLength={50}
                  value={form.code}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, code: event.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                Họ và tên
                <input
                  required
                  maxLength={150}
                  value={form.fullname}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      fullname: event.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                Username
                <input
                  required
                  maxLength={50}
                  value={form.username}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      username: event.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                Mật khẩu ban đầu
                <input
                  required
                  type="password"
                  minLength={6}
                  maxLength={100}
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      password: event.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                Vai trò
                <select
                  value={form.role}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      role: event.target.value as ManagedRole,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="participant">Người tham gia</option>
                  <option value="organizer">Người tổ chức</option>
                </select>
              </label>
              <label className="text-sm font-medium">
                Đơn vị
                <select
                  required
                  value={form.unitId || ''}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      unitId: Number(event.target.value),
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="" disabled>
                    Chọn đơn vị
                  </option>
                  {units.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeCreateForm}
                disabled={isCreating}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isCreating || units.length === 0}
                className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {isCreating ? 'Đang tạo…' : 'Tạo tài khoản'}
              </button>
            </div>
          </form>
        </div>
      )}

      {editingAccount && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/50 p-4">
          <form
            onSubmit={(event) => void handleEdit(event)}
            className="my-auto w-full max-w-xl rounded-xl bg-white p-5 shadow-xl"
            aria-labelledby="edit-account-title"
          >
            <h2 id="edit-account-title" className="text-lg font-bold">
              Chỉnh sửa hồ sơ · {editingAccount.user.code}
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">
                Họ và tên
                <input
                  required
                  minLength={2}
                  maxLength={150}
                  value={editForm.fullname ?? ''}
                  onChange={(event) => setEditForm((current) => ({ ...current, fullname: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                Email
                <input
                  type="email"
                  maxLength={254}
                  value={editForm.email ?? ''}
                  onChange={(event) => setEditForm((current) => ({ ...current, email: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                Username
                <input
                  required
                  minLength={3}
                  maxLength={50}
                  value={editForm.username ?? ''}
                  onChange={(event) => setEditForm((current) => ({ ...current, username: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="text-sm font-medium">
                Đơn vị / Khoa
                <select
                  value={editForm.unitId ?? ''}
                  onChange={(event) => setEditForm((current) => ({ ...current, unitId: event.target.value ? Number(event.target.value) : null }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                >
                  <option value="">Chưa gán đơn vị</option>
                  {units.map((unit) => (
                    <option key={unit.id} value={unit.id}>{unit.name}</option>
                  ))}
                </select>
              </label>
              {editingAccount.user.role === 'organizer' ? (
                <label className="text-sm font-medium sm:col-span-2">
                  Lớp chủ nhiệm
                  <input
                    maxLength={150}
                    value={editForm.homeroomClass ?? ''}
                    onChange={(event) => setEditForm((current) => ({ ...current, homeroomClass: event.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </label>
              ) : editingAccount.user.role === 'participant' ? (
                <>
                  <label className="text-sm font-medium">
                    Lớp sinh hoạt
                    <input
                      maxLength={50}
                      value={editForm.cohort ?? ''}
                      onChange={(event) => setEditForm((current) => ({ ...current, cohort: event.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </label>
                  <label className="text-sm font-medium">
                    Niên khóa
                    <input
                      maxLength={20}
                      placeholder="Ví dụ: 2023-2027"
                      value={editForm.academicYear ?? ''}
                      onChange={(event) => setEditForm((current) => ({ ...current, academicYear: event.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </label>
                  <label className="text-sm font-medium sm:col-span-2">
                    Hình thức đào tạo
                    <select
                      value={editForm.studyMode ?? ''}
                      onChange={(event) => setEditForm((current) => ({ ...current, studyMode: event.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                    >
                      <option value="">Chọn hình thức đào tạo</option>
                      {editForm.studyMode &&
                        !['Chính quy', 'Chính Quy', 'Không chính quy', 'Hợp đồng'].includes(
                          editForm.studyMode,
                        ) && (
                          <option value={editForm.studyMode}>{editForm.studyMode}</option>
                        )}
                      <option value="Chính quy">Chính quy</option>
                      <option value="Không chính quy">Không chính quy</option>
                      <option value="Hợp đồng">Hợp đồng</option>
                    </select>
                  </label>
                </>
              ) : null}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setEditingAccount(null)} disabled={isSavingEdit} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">Hủy</button>
              <button type="submit" disabled={isSavingEdit} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
                {isSavingEdit ? 'Đang lưu…' : 'Lưu thay đổi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {statusTarget && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleStatusChange(statusTarget.account, statusTarget.status, statusNote.trim());
            }}
            className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
            aria-labelledby="status-confirm-title"
          >
            <h2 id="status-confirm-title" className="text-lg font-bold">
              {statusTarget.status === 'locked' ? 'Khóa tài khoản' : 'Vô hiệu hóa tài khoản'}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Thao tác sẽ thu hồi các phiên đăng nhập của <strong>{statusTarget.account.username}</strong>.
            </p>
            <label className="mt-4 block text-sm font-medium">
              Lý do bắt buộc
              <textarea
                required
                minLength={3}
                maxLength={500}
                rows={3}
                value={statusNote}
                onChange={(event) => setStatusNote(event.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                placeholder="Nhập lý do để ghi vào Audit Log"
              />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setStatusTarget(null)} disabled={updatingId !== null} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold">Hủy</button>
              <button type="submit" disabled={updatingId !== null || statusNote.trim().length < 3} className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {updatingId !== null ? 'Đang cập nhật…' : 'Xác nhận'}
              </button>
            </div>
          </form>
        </div>
      )}

      {temporaryPassword && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <h2 className="text-lg font-bold">Mật khẩu tạm thời</h2>
            <p className="mt-1 text-sm text-slate-600">
              Hãy sao chép và gửi mật khẩu này cho người dùng. Mật khẩu chỉ hiển thị lần này và sẽ buộc đổi sau khi đăng nhập.
            </p>
            <code className="mt-4 block break-all rounded-lg bg-slate-100 p-3 text-center font-mono text-lg font-bold">
              {temporaryPassword}
            </code>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => void navigator.clipboard.writeText(temporaryPassword).then(() => toast.success('Đã sao chép mật khẩu.')).catch(() => toast.error('Không thể sao chép mật khẩu.'))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"
              >
                <MdContentCopy aria-hidden="true" /> Sao chép
              </button>
              <button type="button" onClick={() => setTemporaryPassword(null)} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white">Đóng</button>
            </div>
          </div>
        </div>
      )}

      {detailsAccount && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/50 p-4">
          <section className="my-auto max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl">
            <header className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold">Chi tiết tài khoản</h2>
                <p className="mt-1 text-sm text-slate-600">
                  {detailsAccount.user.fullname} · {detailsAccount.username} · {detailsAccount.user.code}
                </p>
                <p className="text-xs text-slate-500">ID tài khoản: {detailsAccount.id}</p>
              </div>
              <button type="button" onClick={() => { setDetailsAccount(null); setDetails(null); }} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold">Đóng</button>
            </header>
            {isLoadingDetails ? (
              <p className="py-10 text-center text-sm text-slate-500">Đang tải chi tiết…</p>
            ) : details ? (
              <div className="mt-5 space-y-5">
                <section className="rounded-lg bg-slate-50 p-3">
                  <h3 className="font-semibold">Phiên đăng nhập</h3>
                  <p className="mt-1 text-sm text-slate-600">
                    Hoạt động phiên gần nhất: {details.lastSessionAt ? new Date(details.lastSessionAt).toLocaleString('vi-VN') : 'Chưa có dữ liệu phiên'}
                  </p>
                  {details.sessions.length === 0 ? (
                    <p className="mt-2 text-sm text-slate-500">Không có phiên đăng nhập để hiển thị.</p>
                  ) : (
                    <ul className="mt-2 divide-y divide-slate-200">
                      {details.sessions.map((session) => {
                        const active = !session.revokedAt && new Date(session.expiresAt).getTime() > Date.now();
                        return (
                          <li key={session.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                            <span>
                              {new Date(session.createdAt).toLocaleString('vi-VN')} · {active ? 'Đang hoạt động' : 'Đã kết thúc'}
                            </span>
                            {active && (
                              <button type="button" disabled={revokingSessionId !== null} onClick={() => void handleRevokeSession(session.id)} className="rounded-md border border-rose-300 px-2 py-1 text-xs font-semibold text-rose-700 disabled:opacity-50">
                                {revokingSessionId === session.id ? 'Đang thu hồi…' : 'Thu hồi phiên'}
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
                <section className="rounded-lg bg-slate-50 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-semibold">Thiết bị đã đăng ký</h3>
                    {details.devices.length > 0 && <a href="/devices" className="text-sm font-semibold text-blue-700 hover:underline">Mở quản lý thiết bị</a>}
                  </div>
                  {details.devices.length === 0 ? (
                    <p className="mt-2 text-sm text-slate-500">Không có thiết bị đã đăng ký.</p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {details.devices.map((device) => (
                        <li key={device.id} className="rounded-md border border-slate-200 bg-white p-2 text-sm">
                          <span className="font-semibold">{device.model || device.platform}</span>
                          <span className="ml-2 text-slate-500">{device.trustStatus} · {device.isActive ? 'Đang gắn' : 'Đã gỡ'}</span>
                          <p className="break-all font-mono text-xs text-slate-500">{device.deviceId}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section className="rounded-lg bg-slate-50 p-3">
                  <h3 className="font-semibold">Audit Log gần đây</h3>
                  {details.auditLogs.length === 0 ? (
                    <p className="mt-2 text-sm text-slate-500">Chưa có lịch sử audit cho tài khoản.</p>
                  ) : (
                    <ul className="mt-2 max-h-52 space-y-2 overflow-y-auto">
                      {details.auditLogs.map((entry) => (
                        <li key={entry.id} className="rounded-md border border-slate-200 bg-white p-2 text-sm">
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="font-semibold">{entry.action}</span>
                            <time className="text-xs text-slate-500">{new Date(entry.createdAt).toLocaleString('vi-VN')}</time>
                          </div>
                          {entry.metadata != null && <pre className="mt-1 whitespace-pre-wrap break-words text-xs text-slate-600">{JSON.stringify(entry.metadata)}</pre>}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            ) : (
              <p className="py-10 text-center text-sm text-slate-500">Không có dữ liệu chi tiết.</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

export default UsersPage;
