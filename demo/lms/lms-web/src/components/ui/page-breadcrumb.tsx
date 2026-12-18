import { FiChevronRight } from 'react-icons/fi';
import { useAuth } from '../../app/auth-provider';
import { Link } from 'react-router-dom';

type Crumb = { label: string; to?: string };

export function PageBreadcrumb({
  pageTitle,
  crumbs,
}: {
  pageTitle: string;
  crumbs?: Crumb[];
}) {
  const lecturer = useAuth().user?.role === 'lecturer';
  const trail: Crumb[] = lecturer
    ? (crumbs?.filter((item) => item.to !== '/') ?? [{ label: pageTitle }])
    : (crumbs ?? [{ label: 'Tổng quan', to: '/' }, { label: pageTitle }]);
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-semibold text-gray-800 dark:text-white/90">
        {pageTitle}
      </h1>
      {trail.length > 1 && (
        <nav aria-label="Breadcrumb">
          <ol className="flex items-center gap-1.5 text-sm">
            {trail.map((item, idx) => {
              const isLast = idx === trail.length - 1;
              return (
                <li
                  key={`${item.label}-${idx}`}
                  className="inline-flex items-center gap-1.5"
                >
                  {item.to && !isLast ? (
                    <Link
                      to={item.to}
                      className="text-gray-500 hover:text-brand-500 dark:text-gray-400 dark:hover:text-brand-400 transition-colors"
                    >
                      {item.label}
                    </Link>
                  ) : (
                    <span
                      className={
                        isLast
                          ? 'font-medium text-gray-800 dark:text-white/90'
                          : 'text-gray-500 dark:text-gray-400'
                      }
                    >
                      {item.label}
                    </span>
                  )}
                  {!isLast && (
                    <FiChevronRight
                      className="h-3.5 w-3.5 text-gray-400"
                      aria-hidden="true"
                    />
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
      )}
    </div>
  );
}
