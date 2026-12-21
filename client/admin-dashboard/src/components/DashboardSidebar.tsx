import { useEffect, useRef, useState } from 'react';
import type { UserProfileDto } from '@gps-attendance/shared';
import { NavLink } from 'react-router-dom';
import {
  MdDevices,
  MdEventNote,
  MdInsights,
  MdLocationOn,
  MdLogout,
  MdManageAccounts,
  MdSchool,
} from 'react-icons/md';
import { Brand } from './layout/Brand';

interface DashboardSidebarProps {
  user: UserProfileDto | null;
  onLogout: () => void;
  isCollapsed?: boolean;
}

interface NavItemProps {
  label: string;
  to: string;
  isCollapsed: boolean;
  Icon: typeof MdEventNote;
}

const ROLE_LABELS: Record<UserProfileDto['role'], string> = {
  admin: 'Quản trị viên',
  organizer: 'Người tổ chức',
  participant: 'Người tham gia',
};

const NavItem = ({ label, to, isCollapsed, Icon }: NavItemProps) => (
  <NavLink
    to={to}
    aria-label={label}
    title={label}
    className={({ isActive }) =>
      `flex min-h-10 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
        isCollapsed ? 'justify-center' : 'justify-center md:justify-start'
      } ${
        isActive ? 'bg-blue-600 font-medium text-white' : 'hover:bg-white/10'
      }`
    }
  >
    <Icon aria-hidden="true" className="shrink-0 text-lg" />
    <span className={isCollapsed ? 'sr-only' : 'hidden md:inline'}>{label}</span>
  </NavLink>
);

const DashboardSidebar = ({
  user,
  onLogout,
  isCollapsed = false,
}: DashboardSidebarProps) => {
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const userInitial = user?.fullname.trim().charAt(0).toUpperCase() || 'U';

  useEffect(() => {
    if (!isAccountMenuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !accountMenuRef.current?.contains(event.target)
      ) {
        setIsAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsAccountMenuOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAccountMenuOpen]);

  return (
    <aside
      id="dashboard-sidebar"
      className={`relative z-20 flex shrink-0 flex-col bg-[#123b2a] p-3 text-green-100 transition-[width] ${
        isCollapsed ? 'w-16' : 'w-16 md:w-60'
      }`}
    >
      <Brand isCollapsed={isCollapsed} />

      <nav className="flex flex-col gap-1.5" aria-label="Điều hướng chính">
        <NavItem label="Tổng quan điểm danh" to="/dashboard" isCollapsed={isCollapsed} Icon={MdEventNote} />
        {user?.role === 'organizer' && (
          <NavItem
            label="Lớp tôi phụ trách"
            to="/my-courses"
            isCollapsed={isCollapsed}
            Icon={MdSchool}
          />
        )}
        {(user?.role === 'admin' || user?.role === 'organizer') && (
          <NavItem
            label="Thống kê vắng học"
            to="/absence-statistics"
            isCollapsed={isCollapsed}
            Icon={MdInsights}
          />
        )}
        {user?.role === 'admin' && (
          <NavItem label="Lớp học phần" to="/course-sections" isCollapsed={isCollapsed} Icon={MdSchool} />
        )}
        {user?.role === 'admin' && (
          <NavItem
            label="Quản lý tài khoản"
            to="/users"
            isCollapsed={isCollapsed}
            Icon={MdManageAccounts}
          />
        )}
        {user?.role === 'admin' && (
          <NavItem
            label="Quản lý thiết bị"
            to="/devices"
            isCollapsed={isCollapsed}
            Icon={MdDevices}
          />
        )}
        <NavItem label="Location Registry" to="/locations" isCollapsed={isCollapsed} Icon={MdLocationOn} />
      </nav>

      <div
        ref={accountMenuRef}
        className="relative mt-auto flex flex-col gap-3 border-t border-blue-300/20 pt-3 text-sm"
      >
        <button
          type="button"
          aria-label={`Tài khoản ${user?.fullname ?? ''}`}
          aria-controls="account-menu-popover"
          aria-expanded={isAccountMenuOpen}
          onClick={() => setIsAccountMenuOpen((isOpen) => !isOpen)}
          className={`flex w-full min-w-0 items-center gap-2 rounded-lg p-1 text-left transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300 ${
            isCollapsed ? 'justify-center' : 'justify-center md:justify-start'
          }`}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-semibold text-white">
            {userInitial}
          </span>
          {!isCollapsed && (
            <>
              <span className="hidden min-w-0 flex-1 md:block">
                <span className="block truncate font-medium text-white">
                  {user?.fullname ?? 'Tài khoản'}
                </span>
                <span className="block truncate text-xs text-blue-200/75">
                  {user ? ROLE_LABELS[user.role] : ''}
                </span>
              </span>
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                className={`h-4 w-4 shrink-0 transition-transform ${
                  isCollapsed ? 'hidden' : 'hidden md:block'
                } ${
                  isAccountMenuOpen ? 'rotate-180' : ''
                }`}
              >
                <path
                  d="m5 7.5 5 5 5-5"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="1.7"
                />
              </svg>
            </>
          )}
        </button>

        {isAccountMenuOpen && user && (
          <section
            id="account-menu-popover"
            aria-label="Tài khoản của tôi"
            className="absolute bottom-full left-0 z-50 mb-2 max-h-[calc(100dvh-6rem)] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl"
          >
            <h2 className="text-sm font-semibold">Tài khoản của tôi</h2>

            <div className="mt-3 flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-semibold text-white">
                {userInitial}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">
                  {user.fullname}
                </div>
                <div className="truncate font-mono text-xs text-slate-500">
                  {user.code}
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700">
                Đang hoạt động
              </span>
            </div>

            <dl className="mt-4 space-y-3 border-t border-slate-100 pt-3 text-xs">
              <div>
                <dt className="text-slate-500">Email</dt>
                <dd className="mt-0.5 flex flex-wrap items-center gap-1.5 font-medium text-slate-800">
                  <span className="break-all">
                    {user.email || 'Chưa cập nhật'}
                  </span>
                  {user.email && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                        user.emailVerified
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {user.emailVerified ? 'Đã xác minh' : 'Chưa xác minh'}
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Số điện thoại</dt>
                <dd className="mt-0.5 font-medium text-slate-800">
                  {user.phone || 'Chưa cập nhật'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Vai trò</dt>
                <dd className="mt-0.5 font-medium text-slate-800">
                  {ROLE_LABELS[user.role]}
                </dd>
              </div>
            </dl>

            <NavLink
              to="/profile"
              onClick={() => setIsAccountMenuOpen(false)}
              className="mt-4 flex min-h-10 items-center justify-center rounded-lg bg-blue-600 px-3 py-2 text-center text-sm font-semibold text-white no-underline transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              Chỉnh sửa thông tin cá nhân
            </NavLink>
          </section>
        )}

        {!isCollapsed && (
          <button
            type="button"
            className="flex min-h-10 w-full items-center justify-center gap-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm font-medium text-red-300 transition-colors hover:bg-red-500 hover:text-white md:justify-start"
            onClick={onLogout}
          >
            <MdLogout aria-hidden="true" className="shrink-0 text-lg" />
            <span className="hidden md:inline">Đăng xuất</span>
          </button>
        )}
      </div>
    </aside>
  );
};

export default DashboardSidebar;
