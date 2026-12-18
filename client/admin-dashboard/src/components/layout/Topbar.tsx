import { MdLogout, MdMenu, MdMenuOpen } from 'react-icons/md';
import { matchPath, useLocation } from 'react-router-dom';

import {
  findNavigationItem,
  NAVIGATION_GROUP_LABEL_KEYS,
} from '../../config/navigation';
import { useRole } from '../../hooks/useRole';
import { useTranslation } from '../../hooks/useTranslation';
import { ROUTE_PATHS } from '../../routes/paths';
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
  const isSessionEdit = editSessionMatch !== null;

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-surface/80 px-4 backdrop-blur-md md:px-6">
      <div className="flex min-w-0 items-center gap-2.5">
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
          className="hidden size-8 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:ring-2 focus-visible:ring-accent md:grid"
        >
          {isSidebarCollapsed ? (
            <MdMenu aria-hidden="true" className="text-[18px]" />
          ) : (
            <MdMenuOpen aria-hidden="true" className="text-[18px]" />
          )}
        </button>

        <nav
          aria-label={t('app.breadcrumbAria')}
          className="flex min-w-0 items-center gap-1.5 truncate text-[13.5px]"
        >
          <span className="hidden shrink-0 text-muted-soft lg:inline">
            {t(NAVIGATION_GROUP_LABEL_KEYS[role])}
          </span>
          <span aria-hidden="true" className="hidden text-line lg:inline">
            /
          </span>
          <span className="truncate font-medium text-ink">{title}</span>
          {isSessionEdit && (
            <>
              <span aria-hidden="true" className="shrink-0 text-line">
                /
              </span>
              <strong className="shrink-0 font-medium text-muted">
                {t('sessions.card.edit')}
              </strong>
            </>
          )}
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <LocaleToggle />
        <ThemeToggle />
        <span aria-hidden="true" className="mx-1 h-4 w-px bg-line" />
        <IconButton
          icon={MdLogout}
          onClick={onLogout}
          label={t('common.logout')}
          title={t('common.logout')}
          className="hover:bg-danger-soft hover:text-danger"
        />
      </div>
    </header>
  );
};
