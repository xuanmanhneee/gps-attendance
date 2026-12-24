import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/ui/app-text';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import type { MyAttendanceSessionResponse } from '@gps-attendance/shared';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiRequestError } from '../../api/api';
import { AttendanceAPI } from '../../api/attendance.api';
import { DluLogo } from '../../components/dlu-logo';
import { DluWatermarkBackground } from '../../components/dlu-watermark-background';
import {
  AnimatedEntrance,
  AnimatedScalePressable,
} from '../../components/ui/animated-effects';
import { COLORS } from '../../constants/theme';
import { useAuth } from '../../context/auth-context';

const CAMPUS_TIME_ZONE = 'Asia/Ho_Chi_Minh';

function startOfWeek(date: Date): Date {
  const result = new Date(`${dateKey(date)}T00:00:00Z`);
  const dayFromMonday = (result.getUTCDay() + 6) % 7;
  result.setUTCDate(result.getUTCDate() - dayFromMonday);
  return result;
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

function dateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CAMPUS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function formatDay(date: Date): string {
  return `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatClock(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '--:--';
  return date.toLocaleTimeString('vi-VN', {
    timeZone: CAMPUS_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function getIsoWeek(date: Date): number {
  const utcDate = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  return Math.ceil(((utcDate.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

function weekLabel(weekStart: Date): string {
  const weekEnd = addDays(weekStart, 6);
  return `Tuần ${getIsoWeek(weekStart)} (${formatDay(weekStart)} – ${formatDay(weekEnd)}/${weekEnd.getUTCFullYear()})`;
}

function getDayLabel(date: Date): string {
  const day = date.getUTCDay();
  return day === 0 ? 'CN' : `T${day + 1}`;
}

function getCourseLabel(session: MyAttendanceSessionResponse): string {
  const course = session.courseSection?.course;
  if (course) return `${course.code} · ${course.name}`;
  return session.courseSection?.code ?? session.title;
}

function getLocationLabel(session: MyAttendanceSessionResponse): string {
  const parts = [
    session.location?.room?.code ? `Phòng ${session.location.room.code}` : null,
    session.location?.building?.code ? `Tòa ${session.location.building.code}` : null,
  ].filter((part): part is string => part !== null);
  return parts.length > 0 ? parts.join(' · ') : 'Chưa có thông tin phòng học';
}

function getSelectedDayHeading(value: string, sessionCount: number): string {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return `${sessionCount} CA HỌC`;
  const weekday = date
    .toLocaleDateString('vi-VN', { timeZone: 'UTC', weekday: 'long' })
    .toLocaleUpperCase('vi-VN');
  const dateLabel = `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${date.getUTCFullYear()}`;
  return `${weekday}, ${dateLabel} · ${sessionCount} CA HỌC`;
}

export default function ScheduleScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { token, logout } = useAuth();
  const [sessions, setSessions] = useState<MyAttendanceSessionResponse[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [selectedDay, setSelectedDay] = useState(() => dateKey(new Date()));
  const [weekMenuVisible, setWeekMenuVisible] = useState(false);

  const loadSessions = useCallback(async (refresh = false) => {
    if (!token) {
      setSessions([]);
      setIsLoading(false);
      return;
    }
    if (refresh) setIsRefreshing(true);

    try {
      const response = await AttendanceAPI.getSessions(token, refresh);
      if (!response.success) throw new Error(response.message || 'Không thể tải lịch học.');
      setSessions(Array.isArray(response.data) ? response.data : []);
      setLoadError(null);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 401) {
        await logout();
        router.replace('/login');
      } else {
        setLoadError(error instanceof Error ? error.message : 'Không thể tải lịch học.');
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

  const weekOptions = useMemo(() => {
    const unique = new Map<string, Date>();
    const current = startOfWeek(new Date());
    unique.set(dateKey(current), current);
    unique.set(dateKey(weekStart), weekStart);
    sessions.forEach((session) => {
      const openAt = new Date(session.openAt);
      if (!Number.isNaN(openAt.getTime())) {
        const start = startOfWeek(openAt);
        unique.set(dateKey(start), start);
      }
    });
    return [...unique.values()].sort((left, right) => right.getTime() - left.getTime());
  }, [sessions, weekStart]);

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)),
    [weekStart],
  );

  const selectedDaySessions = useMemo(
    () => sessions
      .filter((session) => dateKey(new Date(session.openAt)) === selectedDay)
      .sort((left, right) => new Date(left.openAt).getTime() - new Date(right.openAt).getTime()),
    [selectedDay, sessions],
  );

  const sessionNumberById = useMemo(() => {
    const grouped = new Map<number, MyAttendanceSessionResponse[]>();
    for (const session of sessions) {
      const sectionId = session.courseSection?.id;
      if (sectionId === undefined) continue;
      const group = grouped.get(sectionId) ?? [];
      group.push(session);
      grouped.set(sectionId, group);
    }
    const numbers = new Map<number, number>();
    for (const group of grouped.values()) {
      group
        .sort(
          (left, right) =>
            new Date(left.openAt).getTime() - new Date(right.openAt).getTime(),
        )
        .forEach((session, index) => numbers.set(session.id, index + 1));
    }
    return numbers;
  }, [sessions]);

  const openSessionDetail = (sessionId: number) => {
    router.push({ pathname: '/attendance/[id]', params: { id: String(sessionId) } });
  };

  const selectWeek = (date: Date) => {
    const nextWeek = startOfWeek(date);
    setWeekStart(nextWeek);
    const today = new Date();
    setSelectedDay(
      dateKey(today) >= dateKey(nextWeek) && dateKey(today) <= dateKey(addDays(nextWeek, 6))
        ? dateKey(today)
        : dateKey(nextWeek),
    );
    setWeekMenuVisible(false);
  };

  const navigateWeek = (offset: number) => {
    const nextWeek = addDays(weekStart, offset * 7);
    const todayKey = dateKey(new Date());
    const nextWeekKey = dateKey(nextWeek);
    const nextWeekEndKey = dateKey(addDays(nextWeek, 6));
    setWeekStart(nextWeek);
    setSelectedDay(
      todayKey >= nextWeekKey && todayKey <= nextWeekEndKey
        ? todayKey
        : nextWeekKey,
    );
  };

  if (isLoading) {
    return (
      <DluWatermarkBackground style={[styles.loading, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.loadingText}>Đang tải lịch học...</Text>
      </DluWatermarkBackground>
    );
  }

  return (
    <DluWatermarkBackground style={styles.screen}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 10) }]}>
        <View style={styles.headerTitleGroup}>
          <DluLogo size={34} />
          <Text style={styles.title}>LỊCH HỌC</Text>
        </View>
      </View>

      <View style={styles.weekSelector}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tuần trước"
          onPress={() => navigateWeek(-1)}
          style={styles.weekArrow}
        >
          <MaterialCommunityIcons name="chevron-left" size={22} color="#506257" />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Chọn tuần"
          onPress={() => setWeekMenuVisible(true)}
          style={styles.weekButton}
        >
          <Text style={styles.weekButtonText} numberOfLines={1}>{weekLabel(weekStart)}</Text>
          <MaterialCommunityIcons name="chevron-down" size={17} color="#34443A" />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tuần sau"
          onPress={() => navigateWeek(1)}
          style={styles.weekArrow}
        >
          <MaterialCommunityIcons name="chevron-right" size={22} color="#506257" />
        </Pressable>
      </View>

      <View style={styles.dayStrip}>
        {weekDays.map((date) => {
          const key = dateKey(date);
          const selected = key === selectedDay;
          const hasClass = sessions.some((session) => dateKey(new Date(session.openAt)) === key);
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setSelectedDay(key)}
              style={[styles.dayButton, selected && styles.dayButtonSelected]}
            >
              <Text style={[styles.dayName, selected && styles.dayTextSelected]}>{getDayLabel(date)}</Text>
              <Text style={[styles.dayNumber, selected && styles.dayTextSelected]}>{date.getUTCDate()}</Text>
              {hasClass && <View style={[styles.dayDot, selected && styles.dayDotSelected]} />}
            </Pressable>
          );
        })}
      </View>

      <View style={styles.selectedDayHeading}>
        <Text style={styles.selectedDayHeadingText}>
          {getSelectedDayHeading(selectedDay, selectedDaySessions.length)}
        </Text>
      </View>

      {loadError && (
        <Pressable style={styles.errorBanner} onPress={() => void loadSessions(true)}>
          <Text style={styles.errorText}>{loadError}</Text>
          <Text style={styles.retryText}>Thử lại</Text>
        </Pressable>
      )}

      <FlatList
        data={selectedDaySessions}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(insets.bottom, 12) + 16 },
          selectedDaySessions.length === 0 && styles.emptyList,
        ]}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void loadSessions(true)}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
          />
        }
        renderItem={({ item, index }) => {
          const sessionNumber = sessionNumberById.get(item.id);
          return (
            <AnimatedEntrance
              key={`${selectedDay}-${item.id}`}
              delay={Math.min(index * 45, 320)}
            >
              <AnimatedScalePressable
                accessibilityRole="button"
                accessibilityLabel={`Mở chi tiết ${getCourseLabel(item)}, ${formatClock(item.openAt)} đến ${formatClock(item.closeAt)}`}
                onPress={() => openSessionDetail(item.id)}
                style={styles.classCard}
              >
              <View style={styles.sessionIcon}>
                <MaterialCommunityIcons name="school-outline" size={22} color={COLORS.primary} />
              </View>
              <View style={styles.sessionInfo}>
                <View style={styles.sessionTitleRow}>
                  <Text
                    style={styles.sessionTitle}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    {getCourseLabel(item)}
                  </Text>
                </View>
                <View style={styles.sessionMetaRow}>
                  <MaterialCommunityIcons name="map-marker-outline" size={14} color="#5D7063" />
                  <Text style={styles.sessionMetaText} numberOfLines={1}>{getLocationLabel(item)}</Text>
                </View>
                {item.lecturerName ? (
                  <View style={styles.sessionMetaRow}>
                    <MaterialCommunityIcons name="account-outline" size={14} color="#5D7063" />
                    <Text style={styles.sessionMetaText} numberOfLines={1}>{item.lecturerName}</Text>
                  </View>
                ) : null}
                <View style={styles.sessionMetaRow}>
                  <MaterialCommunityIcons name="clock-outline" size={14} color="#5D7063" />
                  <Text style={styles.sessionMetaText}>
                    {formatClock(item.openAt)} – {formatClock(item.closeAt)}
                  </Text>
                  <Text style={styles.metaSeparator}>·</Text>
                  <Text style={styles.sessionMetaText}>
                    {sessionNumber ? `Buổi ${sessionNumber}` : `Phiên #${item.id}`}
                  </Text>
                </View>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={22} color="#7C8D81" />
              </AnimatedScalePressable>
            </AnimatedEntrance>
          );
        }}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListFooterComponent={
          <Text style={styles.pullHint}>↓ Kéo xuống để cập nhật lịch học</Text>
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <MaterialCommunityIcons name="calendar-blank-outline" size={36} color="#7C8D81" />
            <Text style={styles.emptyTitle}>Không có lịch học</Text>
            <Text style={styles.emptyText}>Không có phiên học nào trong ngày {formatDayLabel(selectedDay)}.</Text>
          </View>
        }
      />

      <Modal visible={weekMenuVisible} transparent animationType="fade" onRequestClose={() => setWeekMenuVisible(false)}>
        <View style={styles.modalRoot}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setWeekMenuVisible(false)} />
          <View style={[styles.weekSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Chọn tuần</Text>
            {weekOptions.map((option) => (
              <Pressable key={dateKey(option)} onPress={() => selectWeek(option)} style={styles.weekOption}>
                <Text style={[styles.weekOptionText, dateKey(option) === dateKey(weekStart) && styles.weekOptionSelected]}>
                  {weekLabel(option)}
                </Text>
                {dateKey(option) === dateKey(weekStart) && <MaterialCommunityIcons name="check" size={17} color={COLORS.primary} />}
              </Pressable>
            ))}
          </View>
        </View>
      </Modal>
    </DluWatermarkBackground>
  );
}

function formatDayLabel(value: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  return date.toLocaleDateString('vi-VN', {
    timeZone: CAMPUS_TIME_ZONE,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F6FAF7' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F6FAF7' },
  loadingText: { marginTop: 10, color: '#5D7063', fontSize: 14 },
  header: {
    minHeight: 58,
    paddingHorizontal: 16,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitleGroup: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { color: '#18382A', fontSize: 24, fontWeight: '700', letterSpacing: 0.6 },
  weekSelector: {
    height: 52,
    marginHorizontal: 14,
    paddingHorizontal: 6,
    borderWidth: 1,
    borderColor: '#DDE9E0',
    borderRadius: 13,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    shadowColor: '#183B2A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 1,
  },
  weekArrow: {
    width: 36,
    height: 36,
    borderWidth: 1,
    borderColor: '#DDE9E0',
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  weekButton: {
    flex: 1,
    minWidth: 0,
    height: 40,
    paddingHorizontal: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  weekButtonText: { flexShrink: 1, color: '#34443A', fontSize: 13, fontWeight: '600' },
  dayStrip: { paddingHorizontal: 14, paddingVertical: 14, flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  dayButton: { flex: 1, minHeight: 62, borderRadius: 12, borderWidth: 1, borderColor: '#DDE9E0', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', gap: 3 },
  dayButtonSelected: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  dayName: { color: '#5D7063', fontSize: 11, fontWeight: '600' },
  dayNumber: { color: '#18382A', fontSize: 14, fontWeight: '700' },
  dayTextSelected: { color: '#FFFFFF' },
  dayDot: { position: 'absolute', bottom: 5, width: 5, height: 5, borderRadius: 3, backgroundColor: '#22A45D' },
  dayDotSelected: { backgroundColor: '#FFFFFF' },
  selectedDayHeading: { paddingHorizontal: 16, paddingTop: 1, paddingBottom: 10 },
  selectedDayHeadingText: { color: '#5D7063', fontSize: 12, fontWeight: '600', letterSpacing: 0.6 },
  listContent: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 2 },
  emptyList: { justifyContent: 'center' },
  classCard: {
    minHeight: 94,
    paddingVertical: 12,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DDE9E0',
    backgroundColor: '#FFFFFF',
    shadowColor: '#183B2A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 7,
    elevation: 2,
  },
  classCardPressed: { opacity: 0.8, transform: [{ scale: 0.99 }] },
  sessionIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E9F4ED',
  },
  sessionInfo: { flex: 1, minWidth: 0, gap: 5 },
  sessionTitleRow: { flexDirection: 'row', alignItems: 'center' },
  sessionTitle: { flex: 1, minWidth: 0, color: '#18382A', fontSize: 13, fontWeight: '700' },
  sessionMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  sessionMetaText: { flexShrink: 1, color: '#5D7063', fontSize: 12 },
  metaSeparator: { color: '#7C8D81', fontSize: 12 },
  separator: { height: 10 },
  pullHint: { paddingVertical: 18, color: '#8A9B90', fontSize: 12, textAlign: 'center' },
  emptyState: { alignItems: 'center', paddingHorizontal: 24, paddingVertical: 50 },
  emptyTitle: { marginTop: 10, color: '#34443A', fontSize: 14, fontWeight: '600' },
  emptyText: { marginTop: 5, color: '#5D7063', fontSize: 12, lineHeight: 18, textAlign: 'center' },
  errorBanner: { marginHorizontal: 14, marginBottom: 8, padding: 10, borderRadius: 9, backgroundColor: '#FFF1EF', flexDirection: 'row', justifyContent: 'space-between' },
  errorText: { flex: 1, color: '#A43A34', fontSize: 12 },
  retryText: { color: COLORS.primary, fontSize: 12, fontWeight: '600' },
  modalRoot: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(20, 31, 24, 0.28)' },
  weekSheet: { paddingHorizontal: 18, paddingTop: 10, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: '#FFFFFF' },
  sheetHandle: { width: 38, height: 4, borderRadius: 2, alignSelf: 'center', backgroundColor: '#DDE9E0', marginBottom: 14 },
  sheetTitle: { marginBottom: 8, color: '#18382A', fontSize: 16, fontWeight: '700' },
  weekOption: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#DDE9E0' },
  weekOptionText: { color: '#5D7063', fontSize: 13 },
  weekOptionSelected: { color: COLORS.primary, fontWeight: '700' },
});
