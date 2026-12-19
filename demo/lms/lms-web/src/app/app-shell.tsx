import { useEffect, useRef, useState } from 'react';
import {
  FiBookOpen,
  FiCalendar,
  FiChevronDown,
  FiGrid,
  FiLogOut,
  FiMenu,
  FiMoon,
  FiMoreHorizontal,
  FiRefreshCw,
  FiSearch,
  FiSun,
  FiUsers,
  FiX,
} from 'react-icons/fi';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import logoUrl from '../../../mobile-client/assets/images/logo-dlu.png';
import { useSidebar } from '../context/sidebar-context';
import { useTheme } from '../context/theme-context';
import { useAuth } from './auth-provider';

const mainNavigation = [
  { to: '/', label: 'Tổng quan', icon: FiGrid, end: true, role: 'admin' },
  { to: '/courses', label: 'Lớp học phần', icon: FiBookOpen, role: 'lecturer' },
  {
    to: '/timetable',
    label: 'Thời khóa biểu',
    icon: FiCalendar,
    role: 'lecturer',
  },
  {
    to: '/general-session',
    label: 'Điểm danh chung',
    icon: FiUsers,
    role: 'lecturer',
  },
];

const systemNavigation = [
  { to: '/admin', label: 'Quản trị đào tạo', icon: FiUsers, adminOnly: true },
  {
    to: '/integration',
    adminOnly: true,
    label: 'Tích hợp Attendance',
    icon: FiRefreshCw,
  },
];

export function AppShell() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const {
    isExpanded,
    isMobileOpen,
    isHovered,
    toggleSidebar,
    toggleMobileSidebar,
    closeMobileSidebar,
    setIsHovered,
  } = useSidebar();
  const navigate = useNavigate();

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!user) return null;

  const showLabels = isExpanded || isHovered || isMobileOpen;
  const visibleSystemNav = systemNavigation.filter(
    (item) => !item.adminOnly || user.role === 'admin',
  );
  const initial =
    user.fullname.trim().split(' ').at(-1)?.[0]?.toUpperCase() ?? 'U';
  const roleLabel = user.role === 'admin' ? 'Quản trị viên' : 'Giảng viên';

  function handleQuickSearch(event: React.FormEvent) {
    event.preventDefault();
    const q = quickSearch.trim().toLowerCase();
    if (!q) return;
    if (user?.role === 'admin') {
      if (/tích hợp|sync|đồng bộ/.test(q)) navigate('/integration');
      else if (/quyền|permission/.test(q))
        navigate('/admin?section=permissions');
      else if (/đơn vị|unit/.test(q)) navigate('/admin?section=units');
      else if (/tạo tài khoản|tạo user/.test(q))
        navigate('/admin?section=register');
      else navigate('/admin');
    } else if (/lịch|tkb|thời khóa/.test(q)) {
      navigate('/timetable');
    } else if (q.includes('điểm danh chung')) {
      navigate('/general-session');
    } else {
      navigate('/courses');
    }
    setQuickSearch('');
  }

  return (
    <div className="min-h-screen xl:flex bg-gray-50 dark:bg-gray-900">
      {/* Mobile Backdrop */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-gray-900/50 backdrop-blur-[2px] lg:hidden"
          onClick={closeMobileSidebar}
          aria-hidden="true"
        />
      )}

      {/* TailAdmin Sidebar */}
      <aside
        className={`fixed top-0 left-0 z-50 flex h-screen flex-col border-r border-gray-200 bg-white px-5 text-gray-900 transition-all duration-300 ease-in-out dark:border-gray-800 dark:bg-gray-900 dark:text-white ${
          isExpanded || isMobileOpen
            ? 'w-[290px]'
            : isHovered
              ? 'w-[290px]'
              : 'w-[90px]'
        } ${isMobileOpen ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0`}
        onMouseEnter={() => !isExpanded && setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        {/* Brand */}
        <div
          className={`flex items-center py-6 ${
            !showLabels ? 'lg:justify-center' : 'justify-between'
          }`}
        >
          <NavLink
            to="/"
            onClick={closeMobileSidebar}
            className="flex items-center gap-3 min-w-0"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 p-1.5 dark:bg-brand-500/15">
              <img
                src={logoUrl}
                alt="DLU Logo"
                className="h-full w-full object-contain"
              />
            </div>
            {showLabels && (
              <div className="min-w-0">
                <b className="block truncate text-base font-bold tracking-tight text-gray-900 dark:text-white">
                  DLU LMS
                </b>
                <span className="block truncate text-[11px] font-medium uppercase tracking-wider text-gray-400">
                  Academic Portal
                </span>
              </div>
            )}
          </NavLink>
          {isMobileOpen && (
            <button
              type="button"
              onClick={closeMobileSidebar}
              aria-label="Đóng menu"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800 lg:hidden"
            >
              <FiX className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Navigation Groups */}
        <div className="no-scrollbar flex flex-1 flex-col overflow-y-auto pb-6">
          <nav className="space-y-6" aria-label="Điều hướng chính">
            <div>
              <h2
                className={`mb-3 flex text-xs font-medium uppercase tracking-wider text-gray-400 ${
                  !showLabels ? 'lg:justify-center' : 'justify-start px-3'
                }`}
              >
                {showLabels ? 'Menu' : <FiMoreHorizontal className="h-5 w-5" />}
              </h2>
              <ul className="space-y-1.5">
                {mainNavigation
                  .filter((item) => item.role === user.role)
                  .map(({ to, label, icon: Icon, end }) => (
                    <li key={to}>
                      <NavLink
                        to={to}
                        end={end}
                        onClick={closeMobileSidebar}
                        className={({ isActive }) =>
                          `menu-item ${isActive ? 'menu-item-active' : 'menu-item-inactive'} ${
                            !showLabels ? 'lg:justify-center' : ''
                          }`
                        }
                      >
                        <Icon
                          className="menu-item-icon-size"
                          aria-hidden="true"
                        />
                        {showLabels && (
                          <span className="truncate">{label}</span>
                        )}
                      </NavLink>
                    </li>
                  ))}
              </ul>
            </div>

            {visibleSystemNav.length > 0 && (
              <div>
                <h2
                  className={`mb-3 flex text-xs font-medium uppercase tracking-wider text-gray-400 ${
                    !showLabels ? 'lg:justify-center' : 'justify-start px-3'
                  }`}
                >
                  {showLabels ? (
                    'Hệ thống'
                  ) : (
                    <FiMoreHorizontal className="h-5 w-5" />
                  )}
                </h2>
                <ul className="space-y-1.5">
                  {visibleSystemNav.map(({ to, label, icon: Icon }) => (
                    <li key={to}>
                      <NavLink
                        to={to}
                        onClick={closeMobileSidebar}
                        className={({ isActive }) =>
                          `menu-item ${isActive ? 'menu-item-active' : 'menu-item-inactive'} ${
                            !showLabels ? 'lg:justify-center' : ''
                          }`
                        }
                      >
                        <Icon
                          className="menu-item-icon-size"
                          aria-hidden="true"
                        />
                        {showLabels && (
                          <span className="truncate">{label}</span>
                        )}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </nav>

          {/* Bottom User Card (TailAdmin style) */}
          {showLabels && (
            <div className="mt-auto pt-6">
              <div className="rounded-2xl bg-gray-50 p-4 dark:bg-white/[0.03] border border-gray-100 dark:border-gray-800">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-500 text-sm font-semibold text-white">
                    {initial}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-gray-800 dark:text-white/90">
                      {user.fullname}
                    </p>
                    <p className="truncate text-xs text-gray-500 dark:text-gray-400">
                      {roleLabel} · {user.code}
                    </p>
                  </div>
                </div>
                <p className="mt-2.5 truncate text-[11px] font-medium text-gray-400">
                  Đơn vị: {user.unitCode}
                </p>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div
        className={`flex-1 transition-all duration-300 ease-in-out min-w-0 ${
          isExpanded || isHovered ? 'lg:ml-[290px]' : 'lg:ml-[90px]'
        }`}
      >
        {/* TailAdmin Sticky Header */}
        <header className="sticky top-0 z-30 flex w-full border-b border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900">
          <div className="flex flex-1 items-center justify-between gap-4 px-4 py-3 sm:px-6">
            {/* Left: Sidebar Toggle + Search */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleMobileSidebar}
                aria-label="Mở menu"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-100 dark:border-gray-800 dark:text-gray-400 dark:hover:bg-gray-800 lg:hidden"
              >
                <FiMenu className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label="Thu gọn hoặc mở rộng thanh bên"
                className="hidden h-10 w-10 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-100 dark:border-gray-800 dark:text-gray-400 dark:hover:bg-gray-800 lg:inline-flex"
              >
                <FiMenu className="h-5 w-5" />
              </button>

              <form onSubmit={handleQuickSearch} className="hidden md:block">
                <div className="relative">
                  <FiSearch className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={quickSearch}
                    onChange={(event) => setQuickSearch(event.target.value)}
                    placeholder={
                      user.role === 'admin'
                        ? 'Đi tới người dùng, đơn vị, quyền, tích hợp…'
                        : 'Đi tới lớp học, thời khóa biểu, điểm danh chung…'
                    }
                    className="h-10 w-[300px] xl:w-[380px] rounded-lg border border-gray-200 bg-transparent py-2 pr-4 pl-10 text-sm text-gray-800 shadow-theme-xs placeholder:text-gray-400 focus:border-brand-300 focus:outline-none focus:ring-3 focus:ring-brand-500/10 dark:border-gray-800 dark:bg-white/[0.03] dark:text-white/90 dark:placeholder:text-white/30"
                  />
                </div>
              </form>
            </div>

            {/* Right: School Label + Theme Toggle + User Dropdown */}
            <div className="flex items-center gap-3">
              <div className="hidden text-right xl:block">
                <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                  Trường Đại học Đà Lạt
                </p>
                <p className="text-[11px] text-gray-400">
                  Hệ thống học tập trực tuyến
                </p>
              </div>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={
                  theme === 'dark'
                    ? 'Chuyển sang giao diện sáng'
                    : 'Chuyển sang giao diện tối'
                }
                title={theme === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 hover:bg-gray-100 hover:text-gray-800 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white transition-colors"
              >
                {theme === 'dark' ? (
                  <FiSun className="h-[18px] w-[18px]" />
                ) : (
                  <FiMoon className="h-[18px] w-[18px]" />
                )}
              </button>

              {/* User Dropdown */}
              <div className="relative" ref={dropdownRef}>
                <button
                  type="button"
                  onClick={() => setDropdownOpen((open) => !open)}
                  className="flex items-center gap-2.5 rounded-full py-1 pr-2 pl-1 text-left text-gray-700 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800 transition-colors"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-500 text-sm font-semibold text-white">
                    {initial}
                  </span>
                  <span className="hidden sm:block text-sm font-medium text-gray-700 dark:text-gray-200">
                    {user.fullname}
                  </span>
                  <FiChevronDown
                    className={`hidden sm:block h-4 w-4 text-gray-400 transition-transform ${
                      dropdownOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {dropdownOpen && (
                  <div className="absolute right-0 mt-2.5 w-[250px] rounded-2xl border border-gray-200 bg-white p-3 shadow-theme-lg dark:border-gray-800 dark:bg-gray-dark">
                    <div className="border-b border-gray-100 pb-3 dark:border-gray-800">
                      <p className="text-sm font-semibold text-gray-800 dark:text-white/90">
                        {user.fullname}
                      </p>
                      <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                        {user.code} · {roleLabel}
                      </p>
                      <p className="mt-0.5 text-xs text-gray-400">
                        Đơn vị: {user.unitCode}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDropdownOpen(false);
                        void logout();
                      }}
                      className="mt-2 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-error-600 hover:bg-error-50 dark:text-error-500 dark:hover:bg-error-500/15 transition-colors"
                    >
                      <FiLogOut className="h-4 w-4" />
                      Đăng xuất
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Workspace Container */}
        <main className="mx-auto max-w-[1536px] p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
