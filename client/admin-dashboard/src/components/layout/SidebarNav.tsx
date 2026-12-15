import { NavLink } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { riskApi } from '../../api/risk.api';

import { getNavigationForRole } from '../../config/navigation';
import { useRole } from '../../hooks/useRole';
import { useTranslation } from '../../hooks/useTranslation';
import { NAVIGATION_ICONS } from './navigation-icons';

interface SidebarNavProps {
  isCollapsed: boolean;
}

export const SidebarNav = ({ isCollapsed }: SidebarNavProps) => {
  const role = useRole();
  const { t } = useTranslation();

  const items = getNavigationForRole(role);
  const [alerts, setAlerts] = useState(0);
  useEffect(() => {
    let live = true;
    const load = () => {
      if (!document.hidden)
        void riskApi
          .alerts()
          .then((n) => {
            if (live) setAlerts(n);
          })
          .catch(() => {});
    };
    load();
    const timer = setInterval(load, 60000);
    window.addEventListener('risk-updated', load);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener('risk-updated', load);
    };
  }, [role]);

  return (
    <nav aria-label={t('app.primaryNavAria')}>
      {items.map((item) => {
        const Icon = NAVIGATION_ICONS[item.id];

        return (
          <NavLink
            key={item.id}
            to={item.path}
            aria-label={t(item.labelKey)}
            title={isCollapsed ? t(item.labelKey) : undefined}
            className={({ isActive }) =>
              `my-0.5 flex min-h-[42px] items-center justify-center gap-[11px] rounded-lg px-0 font-semibold no-underline transition-colors ${
                isCollapsed ? '' : 'md:justify-start md:px-3'
              } ${
                isActive
                  ? 'bg-accent-soft text-accent-strong'
                  : 'text-muted hover:bg-surface-subtle hover:text-ink'
              }`
            }
          >
            <Icon aria-hidden="true" className="h-[17px] w-[17px] shrink-0" />
            <span className={`hidden ${isCollapsed ? '' : 'md:inline'}`}>
              {t(item.labelKey)}
              {item.id === 'risk' && alerts > 0 && (
                <span
                  className="ml-2 rounded-full bg-danger-soft px-2 py-0.5 text-xs text-danger"
                  title={t('risk.events')}
                >
                  {alerts}
                </span>
              )}
            </span>
          </NavLink>
        );
      })}
    </nav>
  );
};
