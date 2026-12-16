import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  lmsMobileApi,
  type MobileLmsNotification,
} from '../api/lms.api';
import { useAuth } from './auth-context';

interface NotificationLiveContextValue {
  items: MobileLmsNotification[];
  unreadCount: number;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  markRead: (id: number) => Promise<void>;
}

const NotificationLiveContext = createContext<
  NotificationLiveContextValue | undefined
>(undefined);

const POLL_TIMEOUT_MS = 25_000;
const RETRY_DELAY_MS = 3_000;

export function NotificationLiveProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { isSignedIn } = useAuth();
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<MobileLmsNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<MobileLmsNotification | null>(null);
  const latestIdRef = useRef(0);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showBanner = useCallback((notification: MobileLmsNotification) => {
    setBanner(notification);
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = setTimeout(() => {
      setBanner((current) => (current?.id === notification.id ? null : current));
    }, 6_000);
  }, []);

  const mergeIncoming = useCallback(
    (incoming: MobileLmsNotification[], announce: boolean) => {
      if (incoming.length === 0) return;
      setItems((current) => {
        const byId = new Map(current.map((item) => [item.id, item]));
        for (const next of incoming) {
          byId.set(next.id, next);
        }
        return [...byId.values()].sort((a, b) => b.id - a.id);
      });
      const maxId = Math.max(latestIdRef.current, ...incoming.map((i) => i.id));
      latestIdRef.current = maxId;
      if (announce) {
        showBanner(incoming[0]);
      }
    },
    [showBanner],
  );

  const refresh = useCallback(async () => {
    if (!isSignedIn) return;
    setLoading(true);
    try {
      const data = await lmsMobileApi.getMyNotifications();
      setItems(data);
      latestIdRef.current = data.length
        ? Math.max(...data.map((item) => item.id))
        : 0;
      setError(null);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Không thể tải thông báo.',
      );
    } finally {
      setLoading(false);
    }
  }, [isSignedIn]);

  const markRead = useCallback(async (id: number) => {
    try {
      const updated = await lmsMobileApi.markNotificationRead(id);
      setItems((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
    } catch {
      // Bỏ qua lỗi mạng tạm thời
    }
  }, []);

  // Vòng lặp Long Polling nhận cảnh cáo & thông báo real-time khi sinh viên đang đăng nhập
  useEffect(() => {
    if (!isSignedIn) {
      setItems([]);
      setBanner(null);
      latestIdRef.current = 0;
      return;
    }

    let cancelled = false;
    let appActive = AppState.currentState === 'active';

    const subscription = AppState.addEventListener('change', (state) => {
      appActive = state === 'active';
    });

    const runLoop = async () => {
      await refresh();
      while (!cancelled) {
        if (!appActive) {
          await new Promise((r) => setTimeout(r, 1_500));
          continue;
        }
        try {
          const res = await lmsMobileApi.pollMyNotifications(
            latestIdRef.current,
            POLL_TIMEOUT_MS,
          );
          if (cancelled) break;
          if (res.items.length > 0) {
            mergeIncoming(res.items, true);
          }
          if (res.latestId > latestIdRef.current) {
            latestIdRef.current = res.latestId;
          }
        } catch {
          if (cancelled) break;
          await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
        }
      }
    };

    void runLoop();

    return () => {
      cancelled = true;
      subscription.remove();
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    };
  }, [isSignedIn, mergeIncoming, refresh]);

  const unreadCount = useMemo(
    () => items.filter((item) => !item.readAt).length,
    [items],
  );

  const isBanned = banner?.type === 'EXAM_BANNED';
  const isOpened = banner?.type === 'ATTENDANCE_OPENED';

  return (
    <NotificationLiveContext.Provider
      value={{ items, unreadCount, loading, error, refresh, markRead }}
    >
      {children}
      {banner && (
        <Pressable
          onPress={() => {
            setBanner(null);
            router.push(isOpened ? '/(tabs)/home' : '/notifications');
          }}
          style={[
            styles.banner,
            { top: Math.max(insets.top, 12) + 8 },
            isBanned
              ? styles.bannerBanned
              : isOpened
                ? styles.bannerOpened
                : styles.bannerWarning,
          ]}
        >
          <Ionicons
            name={
              isBanned
                ? 'ban-outline'
                : isOpened
                  ? 'location-outline'
                  : 'warning-outline'
            }
            size={22}
            color="#FFFFFF"
          />
          <View style={styles.bannerBody}>
            <Text style={styles.bannerTitle} numberOfLines={1}>
              {banner.title}
            </Text>
            <Text style={styles.bannerText} numberOfLines={2}>
              {banner.message}
            </Text>
          </View>
          <Pressable
            onPress={(event) => {
              event.stopPropagation();
              setBanner(null);
            }}
            hitSlop={10}
          >
            <Ionicons name="close" size={18} color="#FFFFFF" />
          </Pressable>
        </Pressable>
      )}
    </NotificationLiveContext.Provider>
  );
}

export function useLiveNotifications() {
  const ctx = useContext(NotificationLiveContext);
  if (!ctx) {
    throw new Error(
      'useLiveNotifications must be used within NotificationLiveProvider',
    );
  }
  return ctx;
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 999,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  bannerWarning: {
    backgroundColor: '#D97706',
  },
  bannerBanned: {
    backgroundColor: '#DC2626',
  },
  bannerOpened: {
    backgroundColor: '#006837',
  },
  bannerBody: {
    flex: 1,
    gap: 2,
  },
  bannerTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  bannerText: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 12,
    lineHeight: 16,
  },
});
