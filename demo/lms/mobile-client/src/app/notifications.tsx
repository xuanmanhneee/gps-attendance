import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '../../theme';
import type { MobileLmsNotification } from '../api/lms.api';
import { useLiveNotifications } from '../context/notification-live-context';

const DLU_GREEN = '#006837';

type FilterMode = 'all' | 'unread' | 'read';

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const { items, loading, error, refresh, markRead } = useLiveNotifications();
  const [filter, setFilter] = useState<FilterMode>('all');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        await refresh();
      } finally {
        setRefreshing(false);
      }
    },
    [refresh],
  );

  useFocusEffect(
    useCallback(() => {
      void load(false);
    }, [load]),
  );

  const visible = useMemo(() => {
    if (filter === 'unread') return items.filter((item) => !item.readAt);
    if (filter === 'read') return items.filter((item) => Boolean(item.readAt));
    return items;
  }, [items, filter]);

  const handleMarkRead = async (item: MobileLmsNotification) => {
    if (item.readAt) return;
    await markRead(item.id);
  };

  return (
    <View style={styles.container}>
      <View
        style={[styles.topBar, { paddingTop: Math.max(insets.top, 14) + 8 }]}
      >
        <View style={styles.topRow}>
          <Pressable onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </Pressable>
          <View>
            <Text style={styles.eyebrow}>DLU LMS</Text>
            <Text style={styles.title}>Thông báo & Cảnh báo</Text>
          </View>
        </View>

        <View style={styles.filterRow}>
          {(
            [
              ['all', 'Tất cả'],
              ['unread', 'Chưa đọc'],
              ['read', 'Đã đọc'],
            ] as const
          ).map(([key, label]) => (
            <Pressable
              key={key}
              onPress={() => setFilter(key)}
              style={[styles.pill, filter === key && styles.pillActive]}
            >
              <Text
                style={[
                  styles.pillText,
                  filter === key && styles.pillTextActive,
                ]}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={DLU_GREEN} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => void load(false)} style={styles.retryBtn}>
            <Text style={styles.retryText}>Thử lại</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void load(true)}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons
                name="notifications-off-outline"
                size={40}
                color={colors.textMuted}
              />
              <Text style={styles.emptyTitle}>Chưa có thông báo nào</Text>
              <Text style={styles.hint}>
                Cảnh cáo chuyên cần và thông báo cấm thi từ giảng viên sẽ hiển
                thị tại đây.
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const isBanned = item.type === 'EXAM_BANNED';
            const isOpened = item.type === 'ATTENDANCE_OPENED';
            const unread = !item.readAt;
            return (
              <Pressable
                onPress={() => {
                  void handleMarkRead(item);
                  if (isOpened) router.push('/(tabs)/home');
                }}
                style={[
                  styles.card,
                  isBanned
                    ? styles.cardBanned
                    : isOpened
                      ? styles.cardOpened
                      : styles.cardWarning,
                  unread && styles.cardUnread,
                ]}
              >
                <View
                  style={[
                    styles.iconBox,
                    {
                      backgroundColor: isBanned
                        ? '#FDEAE8'
                        : isOpened
                          ? '#E6F4EC'
                          : '#FFF3D8',
                    },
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
                    color={
                      isBanned
                        ? '#C2413A'
                        : isOpened
                          ? DLU_GREEN
                          : '#A56A00'
                    }
                  />
                </View>
                <View style={styles.body}>
                  <View style={styles.titleRow}>
                    <Text style={styles.cardTitle}>{item.title}</Text>
                    {unread && <View style={styles.unreadDot} />}
                  </View>
                  <Text style={styles.message}>{item.message}</Text>
                  <Text style={styles.meta}>
                    {isOpened
                      ? `Mở điểm danh · ${formatTime(item.createdAt)}`
                      : `Vắng ${item.absentPeriods}/${item.totalPeriods} tiết (${item.absentRate}%) · ${formatTime(item.createdAt)}`}
                  </Text>
                </View>
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  topBar: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 10,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  backBtn: { padding: 6 },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    color: DLU_GREEN,
  },
  title: { fontSize: 20, fontWeight: '700', color: colors.text },
  filterRow: { flexDirection: 'row', gap: 8 },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillActive: { backgroundColor: DLU_GREEN, borderColor: DLU_GREEN },
  pillText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  pillTextActive: { color: '#FFFFFF' },
  list: { padding: 16, gap: 12 },
  card: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 4,
  },
  cardWarning: { borderLeftColor: '#D97706' },
  cardBanned: { borderLeftColor: '#DC2626' },
  cardOpened: { borderLeftColor: DLU_GREEN },
  cardUnread: { backgroundColor: '#FDFEFB' },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1, gap: 4 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: DLU_GREEN,
  },
  message: { fontSize: 13, color: colors.textSecondary, lineHeight: 19 },
  meta: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 24,
  },
  emptyBox: { alignItems: 'center', paddingVertical: 48, gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  hint: { fontSize: 13, color: colors.textSecondary, textAlign: 'center' },
  errorText: { fontSize: 14, color: colors.danger, textAlign: 'center' },
  retryBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: DLU_GREEN,
  },
  retryText: { color: '#FFFFFF', fontWeight: '600' },
});
