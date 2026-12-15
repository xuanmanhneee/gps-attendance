import type { IconType } from 'react-icons';
import {
  MdEventNote,
  MdHistory,
  MdGridView,
  MdInsights,
  MdManageAccounts,
  MdRateReview,
  MdSell,
  MdSmartphone,
} from 'react-icons/md';

import type { NavigationItemId } from '../../config/navigation';

/** Icon hiển thị cho từng mục menu, tách khỏi config để config thuần dữ liệu. */
export const NAVIGATION_ICONS: Record<NavigationItemId, IconType> = {
  overview: MdGridView,
  adminManagement: MdManageAccounts,
  tags: MdSell,
  devices: MdSmartphone,
  activity: MdHistory,
  attendanceSessions: MdEventNote,
  attendanceReviews: MdRateReview,
  statistics: MdInsights,
};
