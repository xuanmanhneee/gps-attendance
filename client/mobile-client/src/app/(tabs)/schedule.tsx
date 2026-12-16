import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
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

import { colors } from '../../../theme';
import {
  lmsMobileApi,
  type MobileTimetableSlot,
} from '../../api/lms.api';

const CAMPUS_TIME_ZONE = 'Asia/Ho_Chi_Minh';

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

function formatDay(date: Date): string {
  return `${String(date.getUTCDate()).padStart(2, '0')}/${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function getIsoDayOfWeek(date: Date): number {
  const day = date.getUTCDay();
  return day === 0 ? 7 : day;
}

function getDayShortLabel(date: Date): string {
  const day = date.getUTCDay();
  return day === 0 ? 'CN' : `T${day + 1}`;
}

function formatMinute(total: number): string {
  const h = String(Math.floor(total / 60)).padStart(2, '0');
  const m = String(total % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export default function ScheduleScreen() {
  const [slots, setSlots] = useState<MobileTimetableSlot[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [selectedDay, setSelectedDay] = useState(() => dateKey(new Date()));

  const loadTimetable = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await lmsMobileApi.getMyTimetable();
      setSlots(data);
      setError(null);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Không thể tải thời khóa biểu.',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadTimetable(false);
    }, [loadTimetable]),
  );

  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );

  const selectedDateObj = useMemo(
    () => new Date(`${selectedDay}T00:00:00Z`),
    [selectedDay],
  );

  const daySlots = useMemo(() => {
    const isoDay = getIsoDayOfWeek(selectedDateObj);
    return slots
      .filter((slot) =>
        slot.scheduledDate
          ? slot.scheduledDate === selectedDay
          : slot.dayOfWeek === isoDay,
      )
      .sort((a, b) => a.startMinute - b.startMinute);
  }, [slots, selectedDay, selectedDateObj]);

  const shiftWeek = (deltaWeeks: number) => {
    const nextStart = addDays(weekStart, deltaWeeks * 7);
    setWeekStart(nextStart);
    setSelectedDay(dateKey(nextStart));
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Thời khóa biểu</Text>
        <View style={styles.weekBar}>
          <Pressable onPress={() => shiftWeek(-1)} style={styles.weekBtn}>
            <Ionicons name="chevron-back" size={18} color={colors.text} />
          </Pressable>
          <Text style={styles.weekLabel}>
            {formatDay(weekStart)} – {formatDay(addDays(weekStart, 6))}
          </Text>
          <Pressable onPress={() => shiftWeek(1)} style={styles.weekBtn}>
            <Ionicons name="chevron-forward" size={18} color={colors.text} />
          </Pressable>
        </View>

        <View style={styles.dayStrip}>
          {weekDays.map((day) => {
            const key = dateKey(day);
            const active = key === selectedDay;
            const isoDay = getIsoDayOfWeek(day);
            const hasSlots = slots.some((s) =>
              s.scheduledDate ? s.scheduledDate === key : s.dayOfWeek === isoDay,
            );
            return (
              <Pressable
                key={key}
                onPress={() => setSelectedDay(key)}
                style={[styles.dayCell, active && styles.dayCellActive]}
              >
                <Text style={[styles.dayShort, active && styles.dayTextActive]}>
                  {getDayShortLabel(day)}
                </Text>
                <Text style={[styles.dayNum, active && styles.dayTextActive]}>
                  {day.getUTCDate()}
                </Text>
                {hasSlots && (
                  <View
                    style={[styles.dot, active && styles.dotActive]}
                  />
                )}
              </Pressable>
            );
          })}
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.hint}>Đang tải lịch học…</Text>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable
            onPress={() => void loadTimetable(false)}
            style={styles.retryBtn}
          >
            <Text style={styles.retryText}>Thử lại</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={daySlots}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadTimetable(true)}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons
                name="calendar-clear-outline"
                size={36}
                color={colors.textMuted}
              />
              <Text style={styles.emptyTitle}>Không có lịch học trong ngày này</Text>
              <Text style={styles.hint}>
                Chọn ngày khác trên thanh tuần để xem các ca học đã đăng ký.
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.card}>
              <View style={styles.timeBadge}>
                <Text style={styles.timeText}>
                  {formatMinute(item.startMinute)}
                </Text>
                <Text style={styles.timeSep}>–</Text>
                <Text style={styles.timeText}>
                  {formatMinute(item.endMinute)}
                </Text>
              </View>
              <View style={styles.cardBody}>
                <Text style={styles.courseCode}>{item.classCode}</Text>
                <Text style={styles.courseName}>{item.className}</Text>
                <Text style={styles.meta}>
                  <Ionicons name="location-outline" size={13} color={colors.textSecondary} />{' '}
                  {item.roomName
                    ? `${item.roomName}${item.buildingName ? ` · ${item.buildingName}` : ''}`
                    : 'Chưa xếp phòng'}
                </Text>
                <Text style={styles.meta}>
                  <Ionicons name="person-outline" size={13} color={colors.textSecondary} />{' '}
                  Giảng viên: {item.lecturerCode}
                </Text>
              </View>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 12,
  },
  title: { fontSize: 22, fontWeight: '700', color: colors.text },
  weekBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  weekBtn: {
    padding: 8,
    borderRadius: 10,
    backgroundColor: colors.background,
  },
  weekLabel: { fontSize: 14, fontWeight: '600', color: colors.text },
  dayStrip: { flexDirection: 'row', justifyContent: 'space-between', gap: 4 },
  dayCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 12,
    gap: 2,
  },
  dayCellActive: { backgroundColor: colors.primary },
  dayShort: { fontSize: 12, color: colors.textSecondary, fontWeight: '500' },
  dayNum: { fontSize: 15, fontWeight: '700', color: colors.text },
  dayTextActive: { color: '#FFFFFF' },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.primary,
    marginTop: 2,
  },
  dotActive: { backgroundColor: '#FFFFFF' },
  list: { padding: 16, gap: 12 },
  card: {
    flexDirection: 'row',
    gap: 14,
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  timeBadge: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryLight,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minWidth: 64,
  },
  timeText: { fontSize: 13, fontWeight: '700', color: colors.primaryDark },
  timeSep: { fontSize: 11, color: colors.primaryDark },
  cardBody: { flex: 1, gap: 3 },
  courseCode: { fontSize: 12, fontWeight: '700', color: colors.primaryDark },
  courseName: { fontSize: 16, fontWeight: '700', color: colors.text },
  meta: { fontSize: 13, color: colors.textSecondary },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  hint: { fontSize: 13, color: colors.textSecondary, textAlign: 'center' },
  errorText: { fontSize: 14, color: colors.danger, textAlign: 'center' },
  retryBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: colors.primary,
  },
  retryText: { color: '#FFFFFF', fontWeight: '600' },
  emptyBox: { alignItems: 'center', paddingVertical: 48, gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
});
