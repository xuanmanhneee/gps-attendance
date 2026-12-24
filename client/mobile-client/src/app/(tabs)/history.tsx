import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import type { AttendanceStatus } from '@gps-attendance/shared';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiRequestError } from '../../api/api';
import { AttendanceAPI, type AttendanceHistoryItem } from '../../api/attendance.api';
import { DluLogo } from '../../components/dlu-logo';
import { DluWatermarkBackground } from '../../components/dlu-watermark-background';
import {
  AnimatedEntrance,
  AnimatedScalePressable,
} from '../../components/ui/animated-effects';
import { COLORS } from '../../constants/theme';
import { useAuth } from '../../context/auth-context';
import { semesterForDate, type SemesterInfo } from '../../utils/semester';

type StatusFilter = 'all' | 'attended' | 'cancelled' | AttendanceStatus;

const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'Tất cả trạng thái' },
  { key: 'attended', label: 'Đã điểm danh (gồm đi muộn)' },
  { key: 'cancelled', label: 'Đã hủy phiên' },
  { key: 'present', label: 'Có mặt đúng giờ' },
  { key: 'late', label: 'Đi muộn' },
  { key: 'absent', label: 'Vắng' },
  { key: 'excused', label: 'Nghỉ phép' },
];

const VALID_STATUS_FILTERS = new Set<StatusFilter>(
  STATUS_FILTERS.map((item) => item.key),
);

function parseStatusFilter(value: string | string[] | undefined): StatusFilter | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !VALID_STATUS_FILTERS.has(raw as StatusFilter)) return null;
  return raw as StatusFilter;
}

const HISTORY_PAGE_SIZE = 10;

type RecordStatusPresentation = {
  label: string;
  color: string;
  background: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
};

function validDate(value: string): Date | null {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value: string): string {
  const date = validDate(value);
  if (!date) return '--/--/----';
  return date.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatTime(value: string | null, fallback: string): string {
  const date = validDate(value ?? fallback);
  if (!date) return '--:--';
  return date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function statusForRecord(record: AttendanceHistoryItem): RecordStatusPresentation {
  if (record.sessionStatus === 'cancelled') {
    return {
      label: 'Đã hủy phiên',
      color: '#5D7063',
      background: '#EDF4EF',
      icon: 'close-circle',
    };
  }
  if (record.status === 'absent' && record.sessionStatus !== 'closed') {
    return {
      label: 'Chờ điểm danh',
      color: '#A56A00',
      background: '#FFF4DB',
      icon: 'clock-outline',
    };
  }
  switch (record.status) {
    case 'present':
      return { label: 'Đã điểm danh', color: '#176B45', background: '#E9F4ED', icon: 'check' };
    case 'late':
      return { label: 'Đi muộn', color: '#A56A00', background: '#FFF4DB', icon: 'clock-outline' };
    case 'absent':
      return { label: 'Vắng học', color: '#C2413A', background: '#FDEAE8', icon: 'close' };
    case 'excused':
      return { label: 'Nghỉ phép', color: '#24784B', background: '#E9F4ED', icon: 'check' };
  }
}

function getHistoryTitle(record: AttendanceHistoryItem): string {
  const course = record.courseSection?.course;
  if (course) return `${course.code} · ${course.name}`;
  if (record.courseSection?.code) return record.courseSection.code;
  const title = record.sessionTitle.trim();
  if (
    title.length < 2 ||
    /^\d{1,2}[/-]\d{1,2}[/-]/.test(title)
  ) {
    return 'Buổi học';
  }
  return title;
}

function getHistorySubtitle(
  record: AttendanceHistoryItem,
  sessionNumber: number | undefined,
): string {
  const room = record.location?.room?.code
    ? `Phòng ${record.location.room.code}`
    : 'Chưa rõ phòng';
  const parts = [room];
  if (sessionNumber !== undefined) parts.push(`Buổi ${sessionNumber}`);
  return parts.join(' · ');
}

export default function HistoryScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    filter?: string;
    from?: string;
    semester?: string;
  }>();
  const insets = useSafeAreaInsets();
  const { token, logout } = useAuth();
  const [records, setRecords] = useState<AttendanceHistoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedSemester, setSelectedSemester] = useState(
    () =>
      (Array.isArray(params.semester) ? params.semester[0] : params.semester) ||
      semesterForDate().key,
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(
    () => parseStatusFilter(params.filter) ?? 'all',
  );
  const [actionMenuVisible, setActionMenuVisible] = useState(false);
  const [visibleCount, setVisibleCount] = useState(HISTORY_PAGE_SIZE);
  const [semesterMenuVisible, setSemesterMenuVisible] = useState(false);
  const [filterMenuVisible, setFilterMenuVisible] = useState(false);
  const cameFromProfile = (Array.isArray(params.from) ? params.from[0] : params.from) === 'profile';

  // Đồng bộ bộ lọc và học kỳ khi điều hướng từ các biểu đồ thống kê ở tab Thông tin.
  useEffect(() => {
    const requestedFilter = parseStatusFilter(params.filter);
    if (requestedFilter) {
      setStatusFilter(requestedFilter);
    } else if (cameFromProfile) {
      setStatusFilter('all');
    }
    const requestedSemester = Array.isArray(params.semester)
      ? params.semester[0]
      : params.semester;
    if (requestedSemester) {
      setSelectedSemester(requestedSemester);
    }
  }, [cameFromProfile, params.filter, params.semester]);

  const loadHistory = useCallback(async (refresh = false) => {
    if (!token) {
      setRecords([]);
      setIsLoading(false);
      return;
    }

    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);

    try {
      const response = await AttendanceAPI.getAttendanceHistory(token);
      if (!response.success) {
        throw new Error(response.message || 'Không thể tải lịch sử điểm danh.');
      }
      setRecords(Array.isArray(response.data) ? response.data : []);
      setLoadError(null);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 401) {
        await logout();
        router.replace('/login');
      } else {
        setLoadError(error instanceof Error ? error.message : 'Không thể tải lịch sử điểm danh.');
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [logout, router, token]);

  useFocusEffect(
    useCallback(() => {
      void loadHistory();
    }, [loadHistory]),
  );

  const semesterOptions = useMemo(() => {
    const options = new Map<string, SemesterInfo>();
    // Luôn có học kỳ hiện tại để thống kê rỗng ở đầu kỳ mới vẫn mở đúng kỳ.
    const current = semesterForDate();
    options.set(current.key, current);
    for (const record of records) {
      const semester = semesterForDate(record.openAt);
      options.set(semester.key, semester);
    }
    return [...options.values()].sort((left, right) => right.sort - left.sort);
  }, [records]);

  useEffect(() => {
    if (!semesterOptions.some((option) => option.key === selectedSemester)) {
      setSelectedSemester(semesterOptions[0]?.key ?? '');
    }
  }, [selectedSemester, semesterOptions]);

  const semesterRecords = useMemo(
    () => records.filter((record) => semesterForDate(record.openAt).key === selectedSemester),
    [records, selectedSemester],
  );
  const sessionNumberByRecordId = useMemo(() => {
    const recordsBySection = new Map<number, AttendanceHistoryItem[]>();
    for (const record of records) {
      const sectionId = record.courseSection?.id;
      if (sectionId === undefined) continue;
      const sectionRecords = recordsBySection.get(sectionId) ?? [];
      sectionRecords.push(record);
      recordsBySection.set(sectionId, sectionRecords);
    }

    const numbers = new Map<number, number>();
    for (const sectionRecords of recordsBySection.values()) {
      sectionRecords
        .sort((left, right) => (validDate(left.openAt)?.getTime() ?? 0) - (validDate(right.openAt)?.getTime() ?? 0))
        .forEach((record, index) => numbers.set(record.id, index + 1));
    }
    return numbers;
  }, [records]);
  const filteredRecords = useMemo(
    () =>
      semesterRecords
        .filter((record) => {
          if (statusFilter === 'all') return true;
          if (statusFilter === 'cancelled') return record.sessionStatus === 'cancelled';
          if (statusFilter === 'attended') {
            return (
              record.sessionStatus !== 'cancelled' &&
              (record.status === 'present' || record.status === 'late')
            );
          }
          // Khớp cách tính số "Vắng" ở thống kê: chỉ tính các phiên đã đóng.
          if (statusFilter === 'absent') {
            return (
              record.status === 'absent' && record.sessionStatus === 'closed'
            );
          }
          return (
            record.sessionStatus !== 'cancelled' &&
            record.status === statusFilter
          );
        })
        .sort((left, right) => {
          const leftTime = validDate(left.openAt)?.getTime() ?? 0;
          const rightTime = validDate(right.openAt)?.getTime() ?? 0;
          return rightTime - leftTime;
        }),
    [semesterRecords, statusFilter],
  );
  const activeFilterLabel =
    STATUS_FILTERS.find((item) => item.key === statusFilter)?.label ??
    'Tất cả trạng thái';
  const visibleRecords = filteredRecords.slice(0, visibleCount);

  useEffect(() => {
    setVisibleCount(HISTORY_PAGE_SIZE);
  }, [selectedSemester, statusFilter]);

  const renderRecord = ({ item, index }: { item: AttendanceHistoryItem; index: number }) => {
    const status = statusForRecord(item);
    const time = formatTime(item.checkedInAt, item.openAt);
    const title = getHistoryTitle(item);
    return (
      <AnimatedEntrance delay={Math.min(index * 40, 320)}>
      <AnimatedScalePressable
        accessibilityRole="button"
        accessibilityLabel={`Xem chi tiết điểm danh ${title}, ${formatDate(item.openAt)}, ${status.label}`}
        onPress={() => router.push({
          pathname: '/attendance/[id]',
          params: { id: String(item.sessionId) },
        })}
        style={[
          styles.recordCard,
          { borderLeftColor: status.color },
        ]}
      >
        <View style={styles.recordDateTime}>
          <Text style={styles.recordDate}>{formatDate(item.openAt)}</Text>
          <Text style={styles.recordTime}>{time}</Text>
        </View>
        <View style={styles.recordContent}>
          <Text style={styles.recordSubject} numberOfLines={2}>{title}</Text>
          <Text style={styles.recordSubtitle} numberOfLines={1}>
            {getHistorySubtitle(item, sessionNumberByRecordId.get(item.id))}
          </Text>
        </View>
        <View style={styles.recordTrailing}>
          <View style={[styles.statusBadge, { backgroundColor: status.background }]}>
            <MaterialCommunityIcons name={status.icon} size={13} color={status.color} />
            <Text style={[styles.statusText, { color: status.color }]} numberOfLines={1}>
              {status.label}
            </Text>
          </View>
          <MaterialCommunityIcons name="chevron-right" size={20} color="#7C8D81" />
        </View>
      </AnimatedScalePressable>
      </AnimatedEntrance>
    );
  };

  if (isLoading) {
    return (
      <DluWatermarkBackground style={[styles.loadingScreen, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.loadingText}>Đang tải lịch sử điểm danh...</Text>
      </DluWatermarkBackground>
    );
  }

  return (
    <DluWatermarkBackground style={styles.screen}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 10) }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={cameFromProfile ? 'Quay lại Thông tin' : 'Quay lại'}
          onPress={() => {
            if (cameFromProfile) {
              router.navigate('/(tabs)/profile');
              return;
            }
            if (router.canGoBack()) router.back();
            else router.replace('/(tabs)');
          }}
          style={styles.backButton}
        >
          <MaterialCommunityIcons name="arrow-left" size={21} color="#18382A" />
        </Pressable>
        <View style={styles.headerTitleGroup}>
          <DluLogo size={28} />
          <Text style={styles.headerTitle}>LỊCH SỬ ĐIỂM DANH</Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Mở menu chức năng lịch sử"
            accessibilityState={{ expanded: actionMenuVisible }}
            onPress={() => setActionMenuVisible(true)}
            style={styles.hamburgerButton}
          >
            <MaterialCommunityIcons name="menu" size={22} color="#18382A" />
          </Pressable>
        </View>
      </View>

      {statusFilter !== 'all' && (
        <View style={styles.activeFilterBar}>
          <View style={styles.activeFilterChip}>
            <MaterialCommunityIcons name="filter-outline" size={14} color={COLORS.primary} />
            <Text style={styles.activeFilterText}>
              Đang lọc: {activeFilterLabel}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Bỏ lọc trạng thái"
              onPress={() => setStatusFilter('all')}
              hitSlop={8}
            >
              <MaterialCommunityIcons name="close-circle" size={16} color="#5D7063" />
            </Pressable>
          </View>
        </View>
      )}

      {semesterMenuVisible && (
        <View style={styles.semesterMenu}>
          {semesterOptions.map((option) => (
            <Pressable
              key={option.key}
              accessibilityRole="button"
              onPress={() => {
                setSelectedSemester(option.key);
                setSemesterMenuVisible(false);
              }}
              style={styles.semesterOption}
            >
              <Text style={[styles.semesterOptionText, option.key === selectedSemester && styles.semesterOptionSelected]}>
                {option.label}
              </Text>
              {option.key === selectedSemester && <MaterialCommunityIcons name="check" size={17} color={COLORS.primary} />}
            </Pressable>
          ))}
        </View>
      )}

      {loadError && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{loadError}</Text>
          <Pressable onPress={() => void loadHistory()}>
            <Text style={styles.retryText}>Thử lại</Text>
          </Pressable>
        </View>
      )}

      <FlatList
        data={visibleRecords}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderRecord}
        onEndReached={() =>
          setVisibleCount((count) =>
            Math.min(count + HISTORY_PAGE_SIZE, filteredRecords.length),
          )
        }
        onEndReachedThreshold={0.4}
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: Math.max(insets.bottom, 12) + 12 },
          visibleRecords.length === 0 && styles.emptyList,
        ]}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void loadHistory(true)}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <MaterialCommunityIcons name="calendar-blank-outline" size={34} color="#7C8D81" />
            <Text style={styles.emptyTitle}>Chưa có lịch sử điểm danh</Text>
            <Text style={styles.emptyDescription}>
              Không tìm thấy buổi học phù hợp với học kỳ và bộ lọc đã chọn.
            </Text>
          </View>
        }
        ListFooterComponent={
          filteredRecords.length > 0 ? (
            <Text style={styles.paginationHint}>
              Hiển thị {visibleRecords.length} trên {filteredRecords.length} buổi
              {visibleRecords.length < filteredRecords.length ? ' · Vuốt để xem thêm' : ''}
            </Text>
          ) : null
        }
      />

      <Modal
        visible={filterMenuVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setFilterMenuVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đóng bộ lọc"
            style={StyleSheet.absoluteFill}
            onPress={() => setFilterMenuVisible(false)}
          />
          <View style={[styles.filterSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Lọc trạng thái</Text>
            {STATUS_FILTERS.map((filter) => (
              <Pressable
                key={filter.key}
                accessibilityRole="button"
                onPress={() => {
                  setStatusFilter(filter.key);
                  setFilterMenuVisible(false);
                }}
                style={styles.filterOption}
              >
                <Text style={[styles.filterOptionText, statusFilter === filter.key && styles.semesterOptionSelected]}>
                  {filter.label}
                </Text>
                {statusFilter === filter.key && <MaterialCommunityIcons name="check" size={18} color={COLORS.primary} />}
              </Pressable>
            ))}
          </View>
        </View>
      </Modal>

      <Modal
        visible={actionMenuVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setActionMenuVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đóng menu chức năng"
            style={StyleSheet.absoluteFill}
            onPress={() => setActionMenuVisible(false)}
          />
          <View style={[styles.filterSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Chức năng lịch sử</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setActionMenuVisible(false);
                setSemesterMenuVisible(true);
              }}
              style={styles.actionMenuOption}
            >
              <MaterialCommunityIcons name="book-open-page-variant-outline" size={20} color={COLORS.primary} />
              <Text style={styles.actionMenuOptionText}>Chọn học kỳ</Text>
              <MaterialCommunityIcons name="chevron-right" size={19} color="#7C8D81" />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setActionMenuVisible(false);
                setFilterMenuVisible(true);
              }}
              style={styles.actionMenuOption}
            >
              <MaterialCommunityIcons name="filter-outline" size={20} color={COLORS.primary} />
              <Text style={styles.actionMenuOptionText}>Lọc trạng thái</Text>
              <MaterialCommunityIcons name="chevron-right" size={19} color="#7C8D81" />
            </Pressable>
          </View>
        </View>
      </Modal>

    </DluWatermarkBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  loadingScreen: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#FFFFFF' },
  loadingText: { marginTop: 10, color: '#5D7063', fontSize: 13 },
  header: {
    minHeight: 52,
    paddingHorizontal: 12,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#DDE9E0',
  },
  backButton: { width: 36, height: 36, alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { color: '#18382A', fontSize: 16, fontWeight: '800', letterSpacing: 0.5 },
  headerTitleGroup: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  hamburgerButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
    borderWidth: 1,
    borderColor: '#DDE9E0',
    backgroundColor: '#FFFFFF',
  },
  semesterMenu: {
    marginHorizontal: 14,
    marginBottom: 6,
    paddingHorizontal: 10,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DDE9E0',
    shadowColor: '#183B2A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  semesterOption: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#DDE9E0' },
  semesterOptionText: { color: '#5D7063', fontSize: 12 },
  semesterOptionSelected: { color: COLORS.primary, fontWeight: '700' },
  errorBanner: { marginHorizontal: 14, marginBottom: 8, padding: 10, borderRadius: 8, backgroundColor: '#FFF1EF', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  errorText: { flex: 1, color: '#A43A34', fontSize: 11 },
  retryText: { color: COLORS.primary, fontSize: 11, fontWeight: '700', marginLeft: 10 },
  listContent: { paddingHorizontal: 14, flexGrow: 1 },
  emptyList: { flexGrow: 1 },
  recordCard: {
    minHeight: 82,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DDE9E0',
    borderLeftWidth: 4,
    backgroundColor: '#FFFFFF',
    shadowColor: '#183B2A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 5,
    elevation: 2,
  },
  recordCardPressed: { opacity: 0.78, transform: [{ scale: 0.99 }] },
  recordDateTime: { width: 72 },
  recordDate: { color: '#34443A', fontSize: 12, fontWeight: '700' },
  recordTime: { marginTop: 3, color: '#5D7063', fontSize: 11 },
  recordContent: { flex: 1, minWidth: 0, gap: 5 },
  recordSubject: { color: '#18382A', fontSize: 13, fontWeight: '700' },
  recordSubtitle: { color: '#5D7063', fontSize: 11 },
  recordTrailing: { alignItems: 'flex-end', justifyContent: 'space-between', alignSelf: 'stretch', gap: 5 },
  statusBadge: {
    maxWidth: 112,
    borderRadius: 12,
    paddingHorizontal: 7,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  statusText: { flexShrink: 1, fontSize: 10, fontWeight: '700', textAlign: 'right' },
  separator: { height: 8 },
  paginationHint: { paddingVertical: 14, color: '#7C8D81', fontSize: 11, textAlign: 'center' },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 70 },
  emptyTitle: { marginTop: 12, color: '#34443A', fontSize: 14, fontWeight: '700' },
  emptyDescription: { marginTop: 6, color: '#5D7063', fontSize: 11, lineHeight: 16, textAlign: 'center' },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(20, 31, 24, 0.28)' },
  filterSheet: { paddingHorizontal: 18, paddingTop: 10, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: '#FFFFFF' },
  sheetHandle: { width: 38, height: 4, borderRadius: 2, alignSelf: 'center', backgroundColor: '#DDE9E0', marginBottom: 14 },
  sheetTitle: { marginBottom: 8, color: '#18382A', fontSize: 15, fontWeight: '800' },
  filterOption: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#DDE9E0' },
  filterOptionText: { color: '#5D7063', fontSize: 12 },
  actionMenuOption: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#DDE9E0',
  },
  actionMenuOptionText: {
    flex: 1,
    color: '#34443A',
    fontSize: 13,
    fontWeight: '600',
  },
  activeFilterBar: {
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 2,
    flexDirection: 'row',
    alignItems: 'center',
  },
  activeFilterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#DDE9E0',
    backgroundColor: '#EDF4EF',
  },
  activeFilterText: {
    color: '#18382A',
    fontSize: 12,
    fontWeight: '600',
  },
});
