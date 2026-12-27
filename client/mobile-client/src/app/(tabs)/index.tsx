import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AppState,
  ActivityIndicator,
  SectionList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/ui/app-text';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import type { MyAttendanceSessionResponse } from '@gps-attendance/shared';

import { AttendanceAPI } from '../../api/attendance.api';
import { ApiRequestError } from '../../api/api';
import { DluLogo } from '../../components/dlu-logo';
import { DluWatermarkBackground } from '../../components/dlu-watermark-background';
import { Card } from '../../components/ui/card';
import {
  AnimatedEntrance,
  AnimatedPulseDot,
  AnimatedScalePressable,
} from '../../components/ui/animated-effects';
import { COLORS } from '../../constants/theme';
import { useAuth } from '../../context/auth-context';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { appAlert } from '../../utils/app-alert';

const CAMPUS_TIME_ZONE = 'Asia/Ho_Chi_Minh';

function getVietnamDateParts(date: Date): {
  year: string;
  month: string;
  day: string;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CAMPUS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';

  return {
    year: part('year'),
    month: part('month'),
    day: part('day'),
  };
}

function localDateKey(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const { year, month, day } = getVietnamDateParts(date);
  return `${year}-${month}-${day}`;
}

function formatVietnameseWeekday(date: Date): string {
  const { year, month, day } = getVietnamDateParts(date);
  const weekday = new Date(
    Date.UTC(Number(year), Number(month) - 1, Number(day)),
  ).getUTCDay();
  return VIETNAMESE_WEEKDAYS[weekday] ?? 'Ngày';
}

function formatDayMonth(date: Date): string {
  const { month, day } = getVietnamDateParts(date);
  return `${day}/${month}`;
}

function formatUpcomingDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Ngày chưa xác định';
  const { year, month, day } = getVietnamDateParts(date);
  return `${formatVietnameseWeekday(date)}, ${day}/${month}/${year}`;
}

const VIETNAMESE_WEEKDAYS = [
  'Chủ nhật',
  'Thứ hai',
  'Thứ ba',
  'Thứ tư',
  'Thứ năm',
  'Thứ sáu',
  'Thứ bảy',
] as const;

function formatVietnameseDate(date: Date): string {
  const { year } = getVietnamDateParts(date);
  return `${formatVietnameseWeekday(date)}, ${formatDayMonth(date)}/${year}`;
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '--:--';
  return date.toLocaleTimeString('vi-VN', {
    timeZone: CAMPUS_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function getAttendanceStatus(session: MyAttendanceSessionResponse): {
  label: string;
  color: string;
  background: string;
} {
  if (session.status === 'cancelled') {
    return { label: 'Đã hủy', color: '#5D7063', background: '#EDF4EF' };
  }

  switch (session.myAttendance.status) {
    case 'present':
      return { label: 'Đã điểm danh', color: '#176B45', background: '#E9F4ED' };
    case 'late':
      return { label: 'Đi muộn', color: '#A56A00', background: '#FFF4DB' };
    case 'excused':
      return { label: 'Có phép', color: '#24784B', background: '#E9F4ED' };
    case 'absent':
      if (session.status === 'open') {
        return { label: 'Đang mở', color: '#176B45', background: '#E9F4ED' };
      }
      if (session.status === 'pending') {
        return { label: 'Chưa mở', color: '#A56A00', background: '#FFF4DB' };
      }
      return { label: 'Vắng', color: '#C2413A', background: '#FDEAE8' };
  }
}

type AttendanceSessionSection = {
  key: 'today' | 'upcoming' | 'pending';
  title: string;
  data: MyAttendanceSessionResponse[];
};

type SessionFilter = 'today' | 'pending';

function getSessionTitle(session: MyAttendanceSessionResponse): string {
  const course = session.courseSection?.course;
  if (course) return `${course.code} · ${course.name}`;
  return session.courseSection?.code ?? session.title;
}

function getLocationLabel(session: MyAttendanceSessionResponse): string {
  const parts = [
    session.location?.room?.code
      ? `Phòng ${session.location.room.code}`
      : null,
    session.location?.building?.code
      ? `Tòa ${session.location.building.code}`
      : null,
  ].filter((part): part is string => part !== null);

  return parts.length > 0 ? parts.join(' · ') : 'Chưa có thông tin phòng học';
}

function getRecordSummary(
  session: MyAttendanceSessionResponse,
  isToday: boolean,
): string {
  if (session.myAttendance.checkedInAt) {
    return `Đã ghi nhận lúc ${formatTime(session.myAttendance.checkedInAt)}`;
  }
  if (
    session.myAttendance.status === 'present' ||
    session.myAttendance.status === 'late'
  ) {
    return 'Đã điểm danh';
  }
  if (session.myAttendance.status === 'excused') {
    return 'Đã được miễn điểm danh';
  }

  switch (session.status) {
    case 'pending':
      return isToday
        ? `Dự kiến mở lúc ${formatTime(session.openAt)}`
        : `Mở ${formatUpcomingDate(session.openAt)} · ${formatTime(session.openAt)}`;
    case 'open':
      return 'Đang chờ bạn điểm danh';
    case 'closed':
      return 'Chưa ghi nhận điểm danh';
    case 'cancelled':
      return 'Phiên đã hủy';
  }
}

export default function AttendanceOverviewScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { token, logout } = useAuth();
  const [sessions, setSessions] = useState<MyAttendanceSessionResponse[]>([]);
  const [today, setToday] = useState(() => new Date());
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [activeFilter, setActiveFilter] = useState<SessionFilter | null>(null);

  useEffect(() => {
    const refreshToday = () => {
      const now = new Date();
      setToday((current) => localDateKey(current) === localDateKey(now) ? current : now);
    };
    const interval = setInterval(refreshToday, 60_000);
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshToday();
    });

    return () => {
      clearInterval(interval);
      appStateSubscription.remove();
    };
  }, []);

  const loadSessions = useCallback(async (refresh = false) => {
    if (!token) {
      setSessions([]);
      setIsLoading(false);
      return;
    }

    if (refresh) {
      setIsRefreshing(true);
    }
    try {
      const response = await AttendanceAPI.getSessions(token, refresh);
      if (!response.success) {
        throw new Error(response.message || 'Không thể tải danh sách lớp');
      }
      setSessions(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 401) {
        await logout();
        router.replace('/login');
      } else {
        appAlert(
          'Lỗi tải danh sách',
          error instanceof Error ? error.message : 'Vui lòng thử lại.',
        );
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [logout, router, token]);

  useFocusEffect(
    useCallback(() => {
      void loadSessions();
    }, [loadSessions]),
  );

  const todayKey = localDateKey(today);
  // Phiên pending không thuộc mục "Hôm nay" dù openAt rơi vào hôm nay.
  const sessionsForToday = useMemo(
    () =>
      sessions
        .filter(
          (session) =>
            session.status !== 'pending' &&
            localDateKey(session.openAt) === todayKey,
        )
        .sort((left, right) => new Date(left.openAt).getTime() - new Date(right.openAt).getTime()),
    [sessions, todayKey],
  );
  // Mọi phiên pending nằm trong mục "Chưa mở", kể cả phiên mở trong hôm nay.
  const notOpenedSessions = useMemo(
    () =>
      sessions
        .filter((session) => {
          if (session.status === 'pending') return true;
          const sessionDate = localDateKey(session.openAt);
          return (
            Boolean(sessionDate) &&
            sessionDate !== todayKey &&
            session.status !== 'closed' &&
            session.status !== 'cancelled'
          );
        })
        .sort((left, right) => new Date(left.openAt).getTime() - new Date(right.openAt).getTime()),
    [sessions, todayKey],
  );
  const sections = useMemo<AttendanceSessionSection[]>(() => {
    if (activeFilter === 'today') {
      return sessionsForToday.length > 0
        ? [{ key: 'today', title: 'PHIÊN HÔM NAY', data: sessionsForToday }]
        : [];
    }
    if (activeFilter === 'pending') {
      return notOpenedSessions.length > 0
        ? [{ key: 'pending', title: 'CHƯA MỞ', data: notOpenedSessions }]
        : [];
    }

    const result: AttendanceSessionSection[] = [];
    if (sessionsForToday.length > 0) {
      result.push({
        key: 'today',
        title: 'PHIÊN HÔM NAY',
        data: sessionsForToday,
      });
    }
    if (notOpenedSessions.length > 0) {
      result.push({
        key: 'pending',
        title: 'CHƯA MỞ',
        data: notOpenedSessions,
      });
    }
    return result;
  }, [activeFilter, notOpenedSessions, sessionsForToday]);
  const notOpenedSessionCount = notOpenedSessions.length;

  const openDetail = (sessionId: number) => {
    router.push({ pathname: '/attendance/[id]', params: { id: String(sessionId) } });
  };

  if (isLoading) {
    return (
      <View style={[styles.loading, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.loadingText}>Đang tải phiên điểm danh hôm nay...</Text>
      </View>
    );
  }

  return (
    <DluWatermarkBackground style={styles.screen}>
      <SectionList
        sections={sections}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={[
          styles.listContent,
          { paddingTop: Math.max(insets.top, 18), paddingBottom: 24 + insets.bottom },
          sections.length === 0 && styles.emptyListContent,
        ]}
        ItemSeparatorComponent={() => <View style={styles.itemSeparator} />}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void loadSessions(true)}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
          />
        }
        ListHeaderComponent={
          <AnimatedEntrance style={styles.listHeader} duration={360}>
            <View style={styles.header}>
              <DluLogo size={48} containerStyle={{ marginRight: 12 }} />
              <View style={styles.headerText}>
                <Text style={styles.title}>ĐIỂM DANH</Text>
                <Text style={styles.subtitle}>
                  {formatVietnameseDate(today)}
                </Text>
              </View>
            </View>
            <View style={styles.summaryRow}>
              {[
                { filter: 'today' as const, label: 'Hôm nay', value: sessionsForToday.length },
                { filter: 'pending' as const, label: 'Chưa mở', value: notOpenedSessionCount },
              ].map((item) => (
                <AnimatedScalePressable
                  key={item.filter}
                  accessibilityRole="button"
                  accessibilityState={{ selected: activeFilter === item.filter }}
                  accessibilityLabel={`${item.label}: ${item.value}`}
                  containerStyle={{ flex: 1 }}
                  onPress={() =>
                    setActiveFilter((current) =>
                      current === item.filter ? null : item.filter,
                    )
                  }
                  style={[
                    styles.summaryCard,
                    { flex: 0 },
                    activeFilter === item.filter && styles.summaryCardSelected,
                  ]}
                >
                  <Text style={styles.summaryLabel}>{item.label}</Text>
                  <Text style={styles.summaryValue}>{item.value}</Text>
                </AnimatedScalePressable>
              ))}
            </View>
          </AnimatedEntrance>
        }
        renderSectionHeader={({ section }) => (
          <View
            style={[
              styles.sectionHeader,
              section.key === 'pending' &&
                !activeFilter &&
                sessionsForToday.length > 0 &&
                styles.upcomingSectionHeader,
              { flexDirection: 'row', alignItems: 'center', gap: 8 },
            ]}
          >
            {section.key === 'today' &&
              section.data.some((session) => session.status === 'open') && (
                <AnimatedPulseDot color={COLORS.primary} size={7} />
              )}
            <Text style={styles.sectionTitle}>{section.title}</Text>
          </View>
        )}
        renderItem={({ item, index, section }) => {
          const isTodaySession = section.key === 'today';
          const status = getAttendanceStatus(item);
          const title = getSessionTitle(item);
          const checkedIn =
            Boolean(item.myAttendance.checkedInAt) ||
            item.myAttendance.status === 'present' ||
            item.myAttendance.status === 'late' ||
            item.myAttendance.status === 'excused';
          return (
            <AnimatedEntrance delay={Math.min(index * 45, 320)}>
            <AnimatedScalePressable
              accessibilityRole="button"
              accessibilityLabel={`Mở chi tiết điểm danh lớp ${title}, ${status.label}`}
              onPress={() => openDetail(item.id)}
              style={styles.sessionCard}
            >
              <View style={styles.sessionMain}>
                <View style={styles.sessionIcon}>
                  <MaterialCommunityIcons name="school-outline" size={22} color={COLORS.primary} />
                </View>
                <View style={styles.sessionInfo}>
                  <View style={styles.sessionTitleRow}>
                    <Text style={styles.sessionTitle} numberOfLines={1} ellipsizeMode="tail">
                      {title}
                    </Text>
                  </View>
                  <View style={styles.sessionMetaRow}>
                    <MaterialCommunityIcons name="map-marker-outline" size={14} color="#5D7063" />
                    <Text style={styles.sessionMetaText} numberOfLines={1}>
                      {getLocationLabel(item)}
                    </Text>
                  </View>
                  <View style={styles.sessionMetaRow}>
                    <MaterialCommunityIcons name="clock-outline" size={14} color="#5D7063" />
                    {section.key !== 'today' && (
                      <>
                        <Text style={styles.sessionMetaText}>{formatUpcomingDate(item.openAt)}</Text>
                        <Text style={styles.metaSeparator}>·</Text>
                      </>
                    )}
                    <Text style={styles.sessionMetaText}>
                      {formatTime(item.openAt)} – {formatTime(item.closeAt)}
                    </Text>
                    <Text style={styles.metaSeparator}>·</Text>
                    <Text style={styles.sessionMetaText}>Bán kính {item.radius}m</Text>
                  </View>
                </View>
              </View>
              <View style={styles.sessionFooter}>
                <View style={styles.recordSummary}>
                  <MaterialCommunityIcons
                    name={checkedIn ? 'check-circle-outline' : 'information-outline'}
                    size={16}
                    color={checkedIn ? COLORS.primary : '#5D7063'}
                  />
                  <Text
                    style={[
                      styles.recordSummaryText,
                      checkedIn && styles.recordSummaryTextComplete,
                    ]}
                    numberOfLines={1}
                  >
                    {getRecordSummary(item, isTodaySession)}
                  </Text>
                </View>
                <View style={styles.detailLink}>
                  <Text style={styles.detailLinkText}>Xem chi tiết</Text>
                  <MaterialCommunityIcons name="chevron-right" size={18} color={COLORS.primary} />
                </View>
              </View>
            </AnimatedScalePressable>
            </AnimatedEntrance>
          );
        }}
        ListEmptyComponent={
          <Card style={styles.emptyCard}>
            <View style={styles.emptyIcon}>
              <MaterialCommunityIcons name="check-all" size={30} color={COLORS.primary} />
            </View>
            <Text style={styles.emptyTitle}>
              {activeFilter === 'pending'
                ? 'Chưa có phiên chưa mở'
                : 'Hôm nay chưa có phiên điểm danh'}
            </Text>
            <Text style={styles.emptyText}>
              {activeFilter === 'pending'
                ? 'Các phiên chưa đến giờ mở, kể cả trong hôm nay, sẽ hiển thị tại đây kèm ngày và giờ mở.'
                : 'Khi được phân công, các phiên đúng ngày hôm nay và các phiên chưa mở sẽ hiển thị tại đây.'}
            </Text>
          </Card>
        }
        ListFooterComponent={
          <Text style={styles.pullHint}>↓ Kéo xuống để cập nhật danh sách</Text>
        }
      />
    </DluWatermarkBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F6FAF7' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F6FAF7' },
  loadingText: { marginTop: 12, color: '#5D7063', fontSize: 14 },
  listContent: { flexGrow: 1, paddingHorizontal: 12 },
  emptyListContent: { justifyContent: 'flex-start' },
  listHeader: { gap: 10, marginBottom: 8 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  headerText: { flex: 1 },
  title: { fontSize: 24, fontWeight: '700', letterSpacing: 0.6, color: '#18382A' },
  subtitle: { marginTop: 3, fontSize: 13, color: '#5D7063' },
  summaryRow: { flexDirection: 'row', gap: 8 },
  summaryCard: {
    flex: 1,
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#DDE9E0',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 5,
  },
  summaryCardSelected: {
    backgroundColor: '#E9F4ED',
    borderColor: '#73B98A',
  },
  summaryCardPressed: { opacity: 0.75, transform: [{ scale: 0.98 }] },
  summaryLabel: { color: '#5D7063', fontSize: 11, fontWeight: '500' },
  summaryValue: { color: '#18382A', fontSize: 14, fontWeight: '700' },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    marginBottom: 8,
  },
  upcomingSectionHeader: { marginTop: 16 },
  sectionTitle: {
    color: '#5D7063',
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.6,
  },
  itemSeparator: { height: 10 },
  sessionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#DDE9E0',
    borderLeftWidth: 4,
    borderLeftColor: '#25804F',
    overflow: 'hidden',
    shadowColor: '#183B2A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 1,
  },
  sessionCardPressed: { opacity: 0.78, transform: [{ scale: 0.99 }] },
  sessionMain: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  sessionIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E9F4ED',
    marginRight: 10,
  },
  sessionInfo: { flex: 1, gap: 5 },
  sessionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  sessionTitle: {
    flex: 1,
    color: '#18382A',
    fontSize: 13,
    fontWeight: '700',
  },
  sessionMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  sessionMetaText: { flexShrink: 1, color: '#5D7063', fontSize: 12 },
  metaSeparator: { color: '#7C8D81', fontSize: 12 },
  sessionFooter: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#DDE9E0',
    backgroundColor: '#F8FBF8',
  },
  recordSummary: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
  recordSummaryText: { flexShrink: 1, color: '#5D7063', fontSize: 11 },
  recordSummaryTextComplete: { color: COLORS.primary, fontWeight: '600' },
  detailLink: { flexDirection: 'row', alignItems: 'center', gap: 1 },
  detailLinkText: { color: COLORS.primary, fontSize: 11, fontWeight: '600' },
  pullHint: {
    paddingVertical: 16,
    color: '#7C8D81',
    fontSize: 12,
    textAlign: 'center',
  },
  emptyCard: { marginTop: 20, alignItems: 'center', paddingVertical: 28, paddingHorizontal: 22 },
  emptyIcon: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#E9F4ED',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: { color: '#18382A', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  emptyText: { marginTop: 7, color: '#717A74', fontSize: 13, lineHeight: 19, textAlign: 'center' },
});
