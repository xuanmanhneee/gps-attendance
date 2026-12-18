import { NAVIGATION_GROUP_LABEL_KEYS } from '../config/navigation';
import { useAuth } from '../hooks/useAuth';
import { useRole } from '../hooks/useRole';
import { useTranslation } from '../hooks/useTranslation';
import { Brand } from './layout/Brand';
import { SidebarNav } from './layout/SidebarNav';

const DashboardSidebar = ({ isCollapsed }: { isCollapsed: boolean }) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const role = useRole();

  const initial = user?.fullname?.trim().charAt(0).toUpperCase() || 'U';

  return (
    <aside
      id="dashboard-sidebar"
      aria-label={t('app.sidebarAria')}
      className={`sticky top-0 flex h-dvh w-16 shrink-0 flex-col border-r border-line bg-surface-subtle/70 transition-[width] duration-200 ease-out ${
        isCollapsed ? 'md:w-16' : 'md:w-[248px]'
      }`}
    >
      <div
        className={`flex h-14 shrink-0 items-center px-2.5 ${
          isCollapsed ? 'justify-center' : 'justify-center md:justify-start md:px-4'
        }`}
      >
        <Brand isCollapsed={isCollapsed} />
      </div>

      <div
        className={`flex-1 overflow-y-auto py-3 ${
          isCollapsed ? 'px-2' : 'px-2 md:px-3'
        }`}
      >
        {!isCollapsed && (
          <p className="mb-1.5 hidden px-2.5 text-[11px] font-medium text-muted-soft md:block">
            {t(NAVIGATION_GROUP_LABEL_KEYS[role])}
          </p>
        )}
        <SidebarNav isCollapsed={isCollapsed} />
      </div>

      {/* Minimalist account footer */}
      <div className="shrink-0 border-t border-line/80 p-2.5">
        <div
          className={`flex items-center gap-2.5 rounded-xl px-2 py-1.5 ${
            isCollapsed ? 'justify-center' : 'justify-center md:justify-start'
          }`}
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface text-xs font-semibold text-ink shadow-xs ring-1 ring-line">
            {initial}
          </span>
          <div
            className={`min-w-0 flex-1 ${
              isCollapsed ? 'hidden' : 'hidden md:block'
            }`}
          >
            <p className="truncate text-[13px] font-medium text-ink">
              {user?.fullname}
            </p>
            <p className="truncate text-[11px] capitalize text-muted-soft">
              {role}
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
};

export default DashboardSidebar;
