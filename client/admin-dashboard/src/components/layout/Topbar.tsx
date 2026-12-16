import { MdMenu, MdLogout } from 'react-icons/md';
import { matchPath, useLocation } from 'react-router-dom';

import {
  findNavigationItem,
  NAVIGATION_GROUP_LABEL_KEYS,
} from '../../config/navigation';
import { useRole } from '../../hooks/useRole';
import { useTranslation } from '../../hooks/useTranslation';
import { ROUTE_PATHS } from '../../routes/paths';
import { useAuth } from '../../hooks/useAuth';
import { ThemeToggle } from './ThemeToggle';
import { LocaleToggle } from './LocaleToggle';
import { IconButton } from '../ui/IconButton';

interface TopbarProps {
  onLogout: () => void;
  isSidebarCollapsed: boolean;
  onToggleSidebar: () => void;
}

export const Topbar = ({
  onLogout,
  isSidebarCollapsed,
  onToggleSidebar,
}: TopbarProps) => {
  const { t } = useTranslation();
  const role = useRole();
  const { pathname } = useLocation();

  const currentItem = findNavigationItem(pathname);
  const title = currentItem
    ? t(currentItem.labelKey)
    : t('common.notFoundTitle');
  const editSessionMatch = matchPath(
    ROUTE_PATHS.attendanceSessionEdit,
    pathname,
  );
  const { user } = useAuth();
  const isSessionEdit = editSessionMatch !== null;

  return (
    <header className="flex h-16 justify-between gap-3 shrink-0 items-center border-b border-line bg-surface px-3 md:px-6">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          aria-label={
            isSidebarCollapsed
              ? t('app.sidebarExpandAria')
              : t('app.sidebarCollapseAria')
          }
          aria-controls="dashboard-sidebar"
          aria-expanded={!isSidebarCollapsed}
          onClick={onToggleSidebar}
          className="hidden md:grid size-10 border border-line shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:ring-2 focus-visible:ring-accent-strong"
        >
          <MdMenu aria-hidden="true" className="text-[19px]" />
        </button>

        <span
          aria-hidden="true"
          className="hidden md:block h-4 w-px shrink-0 bg-line"
        />

        <nav
          aria-label={t('app.breadcrumbAria')}
          className="flex min-w-0 items-center gap-2 truncate text-sm"
        >
          <span className="hidden shrink-0 text-muted lg:inline">
            {t(NAVIGATION_GROUP_LABEL_KEYS[role])}
          </span>
          <span aria-hidden="true" className="hidden text-muted-soft lg:inline">
            /
          </span>
          <span className="truncate font-semibold text-ink">{title}</span>
          {isSessionEdit && (
            <>
              <span aria-hidden="true" className="shrink-0 text-muted-soft">
                /
              </span>
              <strong className="shrink-0 font-semibold text-ink">
                {t('sessions.card.edit')}
              </strong>
            </>
          )}
        </nav>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <LocaleToggle />
        <ThemeToggle />
        <div className="ml-2 hidden items-center gap-3 border-l border-line pl-4 sm:flex">
          <span className="grid size-10 place-items-center rounded-full bg-accent-soft font-semibold text-accent-strong">
            {user?.fullname?.charAt(0).toUpperCase()}
          </span>
          <span className="max-w-40 truncate font-medium">
            {user?.fullname}
          </span>
        </div>
        <IconButton
          icon={MdLogout}
          onClick={onLogout}
          label={t('common.logout')}
          title={t('common.logout')}
        />
      </div>
    </header>
  );
};
