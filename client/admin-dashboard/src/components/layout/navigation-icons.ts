import type { IconType } from 'react-icons';
import {
  MdEventNote,
  MdHistory,
  MdOutlinedFlag,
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
  risk: MdOutlinedFlag,
  attendanceSessions: MdEventNote,
  attendanceReviews: MdRateReview,
  statistics: MdInsights,
};
