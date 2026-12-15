import { useEffect, useState } from 'react';
import {
  FiBookOpen,
  FiGrid,
  FiLogOut,
  FiMenu,
  FiRefreshCw,
  FiX,
} from 'react-icons/fi';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import logoUrl from '../../../mobile-client/assets/images/logo-dlu.png';
import { useAuth } from './auth-provider';

const navigation = [
  { to: '/', label: 'Tổng quan', icon: FiGrid, end: true },
  { to: '/courses', label: 'Lớp học', icon: FiBookOpen },
  { to: '/integration', label: 'Tích hợp', icon: FiRefreshCw },
];

function getPageContext(pathname: string) {
  if (pathname === '/') {
    return {
      title: 'Tổng quan học kỳ',
      subtitle: 'Trường Đại học Đà Lạt · Cổng học tập trực tuyến',
    };
  }
  if (pathname.includes('/create-session')) {
    return {
      title: 'Tạo phiên điểm danh',
      subtitle: 'Thiết lập thời gian, tòa nhà và bán kính GPS',
    };
  }
  if (pathname.includes('/report')) {
    return {
      title: 'Báo cáo chuyên cần',
      subtitle: 'Tổng hợp trạng thái điểm danh theo lớp học phần',
    };
  }
  if (pathname.startsWith('/courses/')) {
    return {
      title: 'Chi tiết lớp học',
      subtitle: 'Danh sách sinh viên và thao tác điểm danh',
    };
  }
  if (pathname.startsWith('/courses')) {
    return {
      title: 'Danh sách lớp học',
      subtitle: 'Quản lý các lớp học phần được phân công',
    };
  }
  if (pathname.startsWith('/attendance/')) {
    return {
      title: 'Chi tiết phiên điểm danh',
      subtitle: 'Theo dõi trạng thái và dữ liệu từ Attendance',
    };
  }
  if (pathname.startsWith('/integration')) {
    return {
      title: 'Tích hợp Attendance',
      subtitle: 'Đồng bộ đơn vị, người dùng và lớp học phần',
    };
  }
  return {
    title: 'Trường Đại học Đà Lạt',
    subtitle: 'Hệ thống học tập trực tuyến',
  };
}

export function AppShell() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenuOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  if (!user) return null;

  const context = getPageContext(pathname);
  const roleLabel = user.role === 'admin' ? 'Quản trị viên' : 'Giảng viên';
  const initial = user.fullname.trim().split(' ').at(-1)?.[0] ?? 'U';

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? 'sidebar--open' : ''}`}>
        <div className="brand">
          <img src={logoUrl} alt="Logo Đại học Đà Lạt" />
          <div>
            <b>DLU LMS</b>
            <span>Academic Portal</span>
          </div>
        </div>
        <button
          type="button"
          className="sidebar__close"
          aria-label="Đóng menu"
          onClick={() => setMenuOpen(false)}
        >
          <FiX />
        </button>

        <p className="sidebar__section-label">Điều hướng</p>
        <nav aria-label="Điều hướng chính">
          {navigation.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              to={to}
              end={end}
              key={to}
              onClick={() => setMenuOpen(false)}
            >
              <Icon aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar__profile">
          <span className="sidebar__role-pill">{roleLabel}</span>
          <b>{user.fullname}</b>
          <small>
            {user.code} · {user.unitCode}
          </small>
        </div>
      </aside>

      {menuOpen && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="Đóng menu"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <div className="app-main">
        <header className="topbar">
          <button
            type="button"
            className="icon-button menu-button"
            aria-label="Mở menu"
            onClick={() => setMenuOpen(true)}
          >
            <FiMenu />
          </button>
          <div className="topbar__context">
            <b>{context.title}</b>
            <span>{context.subtitle}</span>
          </div>
          <div className="topbar__user">
            <div className="topbar__user-meta">
              <b>{user.fullname}</b>
              <span>
                {user.code} · {roleLabel}
              </span>
            </div>
            <span className="avatar" aria-hidden="true">
              {initial}
            </span>
            <button
              type="button"
              className="icon-button icon-button--danger"
              aria-label="Đăng xuất"
              title="Đăng xuất"
              onClick={() => void logout()}
            >
              <FiLogOut />
            </button>
          </div>
        </header>
        <main className="workspace">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
