import { NavLink } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { riskApi } from '../../api/risk.api';

import { getNavigation } from '../../config/navigation';
import { useAuth } from '../../hooks/useAuth';
import { useTranslation } from '../../hooks/useTranslation';
import { NAVIGATION_ICONS } from './navigation-icons';

interface SidebarNavProps {
  isCollapsed: boolean;
}

export const SidebarNav = ({ isCollapsed }: SidebarNavProps) => {
  const { user } = useAuth();
  const { t } = useTranslation();

  const items = user ? getNavigation(user) : [];
  const [alerts, setAlerts] = useState(0);
  useEffect(() => {
    if (!user?.permissions.includes('risk.alerts')) return;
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
  }, [user]);

  return (
    <nav aria-label={t('app.primaryNavAria')} className="space-y-0.5">
      {items.map((item) => {
        const Icon = NAVIGATION_ICONS[item.id];
        const hasRiskAlert = item.id === 'risk' && alerts > 0;

        return (
          <NavLink
            key={item.id}
            to={item.path}
            aria-label={t(item.labelKey)}
            title={isCollapsed ? t(item.labelKey) : undefined}
            className={({ isActive }) =>
              `group relative flex min-h-[36px] items-center justify-center gap-2.5 rounded-lg px-0 text-[13.5px] no-underline transition-all duration-150 ${
                isCollapsed ? '' : 'md:justify-start md:px-2.5'
              } ${
                isActive
                  ? 'bg-surface font-medium text-ink shadow-[0_1px_2px_rgba(0,0,0,0.05)] ring-1 ring-line'
                  : 'font-normal text-muted hover:bg-surface/60 hover:text-ink'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <div className="relative flex shrink-0 items-center justify-center">
                  <Icon
                    aria-hidden="true"
                    className={`size-[18px] transition-colors ${
                      isActive
                        ? 'text-ink'
                        : 'text-muted-soft group-hover:text-ink'
                    }`}
                  />
                  {hasRiskAlert && isCollapsed && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-danger ring-2 ring-surface-subtle"
                    />
                  )}
                </div>
                <span
                  className={`hidden min-w-0 flex-1 items-center justify-between gap-2 truncate ${
                    isCollapsed ? '' : 'md:flex'
                  }`}
                >
                  <span className="truncate">{t(item.labelKey)}</span>
                  {hasRiskAlert && (
                    <span
                      className="rounded-full bg-danger-soft px-1.5 py-0.5 font-mono text-[11px] font-medium text-danger"
                      title={t('risk.events')}
                    >
                      {alerts}
                    </span>
                  )}
                </span>
              </>
            )}
          </NavLink>
        );
      })}
    </nav>
  );
};
