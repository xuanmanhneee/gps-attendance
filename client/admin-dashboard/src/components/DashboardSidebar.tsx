import { useTranslation } from '../hooks/useTranslation';
import { Brand } from './layout/Brand';
import { SidebarNav } from './layout/SidebarNav';

const DashboardSidebar = ({ isCollapsed }: { isCollapsed: boolean }) => {
  const { t } = useTranslation();
  return (
    <aside
      id="dashboard-sidebar"
      aria-label={t('app.sidebarAria')}
      className={`sticky top-0 flex h-dvh w-16 shrink-0 flex-col
        overflow-y-auto border-r border-line bg-surface px-2 pt-[22px] pb-3
        transition-[width,padding] duration-200 ease-out
        ${isCollapsed ? 'md:w-16' : 'md:w-64 md:px-4'}`}
    >
      <Brand isCollapsed={isCollapsed} />

      <SidebarNav isCollapsed={isCollapsed} />
    </aside>
  );
};

export default DashboardSidebar;
