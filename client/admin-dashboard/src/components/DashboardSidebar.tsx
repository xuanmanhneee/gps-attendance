import type { UserProfileDto } from '@gps-attendance/shared';
import { NavLink } from 'react-router-dom';

interface DashboardSidebarProps {
  user: UserProfileDto | null;
  onLogout: () => void;
  isCollapsed?: boolean;
}

interface NavItemProps {
  label: string;
  to: string;
}

const ROLE_LABELS: Record<UserProfileDto['role'], string> = {
  admin: 'Quản trị viên',
  organizer: 'Người tổ chức',
  participant: 'Người tham gia',
};

const NavItem = ({ label, to }: NavItemProps) => (
  <NavLink
    to={to}
    className={({ isActive }) =>
      `w-full rounded-lg px-3 py-2 text-left text-[13.5px] ${
        isActive ? 'bg-blue-600 font-medium text-white' : 'hover:bg-[#1e2130]'
      }`
    }
  >{label}</NavLink>
);

const DashboardSidebar = ({
  user,
  onLogout,
  isCollapsed = false,
}: DashboardSidebarProps) => (
  <aside
    className={`bg-[#14161f] text-gray-300 flex flex-col p-3 shrink-0 transition-[width] ${
      isCollapsed ? 'w-16' : 'w-56'
    }`}
  >
    <div className="text-[15px] font-semibold px-2 pb-6 flex items-center gap-2">
      {isCollapsed ? 'GPS' : 'GPS Attendance'}
    </div>

    <nav className="flex flex-col gap-0.5" aria-label="Điều hướng chính">
      <NavItem label="Phiên điểm danh" to="/dashboard" />
      {user?.role === 'admin' && (
        <NavItem label="Lớp học phần" to="/course-sections" />
      )}
      <NavItem label="Hồ sơ cá nhân" to="/profile" />
      <NavItem label="Quản lý thiết bị" to="/devices" />
      <NavItem label="Location Registry" to="/locations" />
    </nav>

    {!isCollapsed && (
    <div className="mt-auto pt-4 border-t border-gray-700 text-sm flex flex-col gap-3">
      <div className="flex items-center gap-2 px-1">
        <div className="w-7 h-7 rounded-full bg-blue-600 flex items-center justify-center text-[11px] font-semibold text-white">
          {user?.fullname?.charAt(0).toUpperCase()}
        </div>

        <div>
          <div>{user?.fullname}</div>
          <div className="text-xs text-gray-500">
            {user ? ROLE_LABELS[user.role] : ''}
          </div>
        </div>
      </div>

      <button
        type="button"
        className="w-full rounded-lg bg-red-500/10 px-3 py-2 text-sm font-medium text-red-300 transition-colors hover:bg-red-500 hover:text-white"
        onClick={onLogout}
      >
        Đăng xuất
      </button>
    </div>
    )}
  </aside>
);

export default DashboardSidebar;
