import { matchPath } from 'react-router-dom';
import type { TranslationKey } from '../i18n/translation-keys';
import { ROUTE_PATHS } from '../routes/paths.ts';
import type { DashboardUser } from '../context/auth-context-value';

export type NavigationItemId =
  | 'overview'
  | 'adminManagement'
  | 'tags'
  | 'devices'
  | 'activity'
  | 'risk'
  | 'attendanceSessions'
  | 'attendanceReviews'
  | 'statistics';

export type NavigationItem = {
  id: NavigationItemId;
  /** Translation key cho label menu, đồng thời dùng làm tiêu đề page. */
  labelKey: TranslationKey;
  /**
   * Translation key cho mô tả ngắn dưới tiêu đề page.
   *
   * Bỏ trống khi page tự dựng heading theo quyền (vd Tổng quan).
   */
  descriptionKey?: TranslationKey;
  path: string;
  allowed: (user: DashboardUser) => boolean;
};

/**
 * Menu theo quyền.
 *
 * `path` đồng thời là route được phép truy cập, nên menu và route không thể
 * lệch nhau. Route con (vd `/sessions/:id`) kế thừa quyền của route cha.
 */
export const NAVIGATION_ITEMS: readonly NavigationItem[] = [
  {
    id: 'overview',
    labelKey: 'navigation.overview',
    path: ROUTE_PATHS.overview,
    allowed: (user) => user.permissions.includes('operations.read'),
  },
  {
    id: 'adminManagement',
    labelKey: 'navigation.adminManagement',
    descriptionKey: 'pages.adminManagement.description',
    path: ROUTE_PATHS.adminManagement,
    allowed: (user) =>
      user.readPermissions ||
      user.createAccount ||
      user.permissions.includes('user.assignUnit') ||
      user.permissions.includes('unit.update'),
  },
  {
    id: 'tags',
    labelKey: 'navigation.tags',
    descriptionKey: 'pages.tags.description',
    path: ROUTE_PATHS.tags,
    allowed: (user) => user.permissions.includes('tag.read'),
  },
  {
    id: 'attendanceSessions',
    labelKey: 'navigation.attendanceSessions',
    descriptionKey: 'sessions.page.description',
    path: ROUTE_PATHS.attendanceSessions,
    allowed: (user) => user.permissions.includes('session.list'),
  },
  {
    id: 'attendanceReviews',
    labelKey: 'navigation.attendanceReviews',
    descriptionKey: 'pages.attendanceReviews.description',
    path: ROUTE_PATHS.attendanceReviews,
    allowed: (user) => user.permissions.includes('review.read'),
  },
  {
    id: 'devices',
    labelKey: 'navigation.devices',
    path: ROUTE_PATHS.devices,
    allowed: (user) => user.devicesAll,
  },
  {
    id: 'risk',
    labelKey: 'navigation.risk',
    path: ROUTE_PATHS.risk,
    allowed: (user) =>
      user.riskAll || user.permissions.includes('risk.readSession'),
  },
  {
    id: 'activity',
    labelKey: 'navigation.activity',
    path: ROUTE_PATHS.activity,
    allowed: (user) => user.permissions.includes('audit.read'),
  },
  {
    id: 'statistics',
    labelKey: 'navigation.statistics',
    descriptionKey: 'pages.statistics.description',
    path: ROUTE_PATHS.statistics,
    allowed: (user) => user.permissions.includes('analytics.read'),
  },
];

export const getNavigation = (user: DashboardUser) =>
  NAVIGATION_ITEMS.filter((item) => item.allowed(user));

export const getDefaultRoute = (user: DashboardUser) => {
  const items = getNavigation(user);
  return (
    items.find(
      (item) => item.id === 'overview' || item.id === 'attendanceSessions',
    )?.path ??
    items[0]?.path ??
    ROUTE_PATHS.login
  );
};

/** Route con của `itemPath` cũng được coi là đang active. */
export const isNavigationItemActive = (
  itemPath: string,
  pathname: string,
): boolean => !!matchPath({ path: itemPath, end: false }, pathname);

export const findNavigationItem = (
  pathname: string,
): NavigationItem | undefined =>
  NAVIGATION_ITEMS.find((item) => isNavigationItemActive(item.path, pathname));

export const isKnownPath = (pathname: string): boolean =>
  findNavigationItem(pathname) !== undefined;

export function canVisit(user: DashboardUser, path: string) {
  if (matchPath(ROUTE_PATHS.attendanceSessionCreate, path))
    return user.permissions.includes('session.create');
  if (matchPath(ROUTE_PATHS.attendanceSessionEdit, path))
    return user.permissions.includes('session.update');
  if (matchPath(ROUTE_PATHS.attendanceSessionDetail, path))
    return user.permissions.includes('session.read');
  return findNavigationItem(path)?.allowed(user) ?? false;
}
