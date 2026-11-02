import type { IconType } from 'react-icons';
import {
  MdAccountBalance,
  MdEventNote,
  MdFactCheck,
  MdGridView,
  MdGroup,
  MdInsights,
  MdManageAccounts,
  MdSell,
} from 'react-icons/md';

import type { NavigationItemId } from '../../config/navigation';

/** Icon hiển thị cho từng mục menu, tách khỏi config để config thuần dữ liệu. */
export const NAVIGATION_ICONS: Record<NavigationItemId, IconType> = {
  overview: MdGridView,
  adminManagement: MdManageAccounts,
  users: MdGroup,
  units: MdAccountBalance,
  tags: MdSell,
  attendanceSessions: MdEventNote,
  attendanceRecords: MdFactCheck,
  statistics: MdInsights,
};
