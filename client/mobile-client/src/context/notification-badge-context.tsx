import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AttendanceAPI } from '../api/attendance.api';
import { useAuth } from './auth-context';

export const NOTIFICATION_READ_IDS_PREFIX = 'attendance-notification-read:';

interface NotificationBadgeContextValue {
  unreadCount: number;
  setUnreadCount: (count: number) => void;
  refreshUnreadCount: () => Promise<void>;
}

const NotificationBadgeContext = createContext<NotificationBadgeContextValue | undefined>(
  undefined,
);

const REFRESH_INTERVAL_MS = 30_000;

/**
 * Đồng bộ số lượng thông báo chưa đọc toàn ứng dụng để badge trên icon chuông
 * luôn cập nhật ngay khi có thông báo mới hoặc khi người dùng đánh dấu đã đọc.
 */
export function NotificationBadgeProvider({ children }: { children: ReactNode }) {
  const { token, user } = useAuth();
  const [unreadCount, setUnreadCountState] = useState(0);
  const inFlightRef = useRef(false);

  const setUnreadCount = useCallback((count: number) => {
    setUnreadCountState(Math.max(0, Math.floor(count)));
  }, []);

  const refreshUnreadCount = useCallback(async () => {
    if (!token || !user?.id || inFlightRef.current) {
      if (!token) setUnreadCountState(0);
      return;
    }

    inFlightRef.current = true;
    try {
      const storageKey = `${NOTIFICATION_READ_IDS_PREFIX}${user.id}`;
      const [
        eventsResponse,
        sessionsResponse,
        bindingRequestResponse,
        storedReadIds,
      ] = await Promise.all([
        AttendanceAPI.getAttendanceHistoryEvents(token),
        AttendanceAPI.getSessions(token),
        AttendanceAPI.getMyDeviceBindingRequest(token),
        AsyncStorage.getItem(storageKey),
      ]);

      if (!eventsResponse.success || !sessionsResponse.success) {
        return;
      }
      if (!bindingRequestResponse.success) {
        console.warn(
          'Unable to refresh device binding notification badge:',
          bindingRequestResponse.message,
        );
      }

      const events = Array.isArray(eventsResponse.data) ? eventsResponse.data : [];
      const sessions = Array.isArray(sessionsResponse.data) ? sessionsResponse.data : [];

      const notificationIds = new Set<string>();
      for (const event of events) {
        notificationIds.add(`event-${event.id}`);
      }
      for (const session of sessions) {
        if (
          (session.status === 'open' || session.status === 'pending') &&
          session.myAttendance.status === 'absent' &&
          !session.myAttendance.checkedInAt
        ) {
          notificationIds.add(`session-${session.id}-${session.status}`);
        }
      }
      const bindingRequest =
        bindingRequestResponse.success ? bindingRequestResponse.data : null;
      if (bindingRequest && bindingRequest.status !== 'PENDING') {
        notificationIds.add(
          `device-binding-${bindingRequest.id}-${bindingRequest.status}`,
        );
      }

      let readIds = new Set<string>();
      if (storedReadIds) {
        try {
          readIds = new Set(JSON.parse(storedReadIds) as string[]);
        } catch {
          readIds = new Set<string>();
        }
      }

      let unread = 0;
      notificationIds.forEach((id) => {
        if (!readIds.has(id)) unread += 1;
      });
      setUnreadCountState(unread);
    } catch (error) {
      console.warn('Unable to refresh notification badge:', error);
    } finally {
      inFlightRef.current = false;
    }
  }, [token, user?.id]);

  useEffect(() => {
    if (!token || !user?.id) {
      setUnreadCountState(0);
      return;
    }

    void refreshUnreadCount();
    const interval = setInterval(() => {
      void refreshUnreadCount();
    }, REFRESH_INTERVAL_MS);

    return () => clearInterval(interval);
  }, [refreshUnreadCount, token, user?.id]);

  return (
    <NotificationBadgeContext.Provider
      value={{ unreadCount, setUnreadCount, refreshUnreadCount }}
    >
      {children}
    </NotificationBadgeContext.Provider>
  );
}

export function useNotificationBadge(): NotificationBadgeContextValue {
  const context = useContext(NotificationBadgeContext);
  if (!context) {
    throw new Error(
      'useNotificationBadge must be used within a NotificationBadgeProvider',
    );
  }
  return context;
}
