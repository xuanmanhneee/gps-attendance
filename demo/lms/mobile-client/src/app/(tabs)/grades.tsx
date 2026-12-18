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

import { colors } from '../../../theme';
import { lmsMobileApi, type MobileCourseGrade } from '../../api/lms.api';

const DLU_GREEN = '#006837';

export default function GradesScreen() {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<MobileCourseGrade[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadGrades = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [data, notifications] = await Promise.all([
        lmsMobileApi.getMyGrades(),
        lmsMobileApi.getMyNotifications().catch(() => []),
      ]);
      setItems(data);
      setUnreadCount(notifications.filter((n) => !n.readAt).length);
      setError(null);
    } catch (reason) {
      setItems([]);
      setUnreadCount(0);
      setError(
        reason instanceof Error ? reason.message : 'Không thể tải bảng điểm.',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadGrades(false);
    }, [loadGrades]),
  );

  const overview = useMemo(() => {
    const totalCredits = items.reduce(
      (sum, item) => sum + (item.credits ?? 0),
      0,
    );
    const eligible = items.reduce(
      (sum, item) => sum + item.eligibleSessionCount,
      0,
    );
    const attended = items.reduce(
      (sum, item) => sum + item.presentCount + item.lateCount,
      0,
    );
    const avgAttendance = eligible
      ? Math.round((1000 * attended) / eligible) / 10
      : null;
    return { count: items.length, totalCredits, avgAttendance };
  }, [items]);

  return (
    <View style={styles.container}>
      <View
        style={[styles.header, { paddingTop: Math.max(insets.top, 14) + 8 }]}
      >
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <View>
            <Text style={styles.eyebrow}>DLU LMS</Text>
            <Text style={styles.title}>Học phần & Điểm số</Text>
          </View>
          <Pressable
            onPress={() => router.push('/notifications')}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderRadius: 999,
              backgroundColor: '#E8F5E9',
            }}
          >
            <Ionicons
              name="notifications-outline"
              size={18}
              color={DLU_GREEN}
            />
            <Text style={{ fontSize: 12, fontWeight: '700', color: DLU_GREEN }}>
              {unreadCount > 0 ? `${unreadCount} mới` : 'Thông báo'}
            </Text>
          </Pressable>
        </View>
        <Text style={styles.subtitle}>
          Chuyên cần (10%) · Giữa kỳ (30%) · Cuối kỳ (60%)
        </Text>

        <View style={styles.kpiStrip}>
          <View style={styles.kpiCell}>
            <Text style={styles.kpiVal}>{overview.count}</Text>
            <Text style={styles.kpiLabel}>Học phần</Text>
          </View>
          <View style={styles.kpiDivider} />
          <View style={styles.kpiCell}>
            <Text style={styles.kpiVal}>{overview.totalCredits}</Text>
            <Text style={styles.kpiLabel}>Tín chỉ</Text>
          </View>
          <View style={styles.kpiDivider} />
          <View style={styles.kpiCell}>
            <Text style={styles.kpiVal}>
              {overview.avgAttendance === null
                ? '—'
                : overview.avgAttendance + '%'}
            </Text>
            <Text style={styles.kpiLabel}>Chuyên cần TB</Text>
          </View>
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={DLU_GREEN} />
          <Text style={styles.hint}>Đang tải danh sách học phần…</Text>
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable
            onPress={() => void loadGrades(false)}
            style={styles.retryBtn}
          >
            <Text style={styles.retryText}>Thử lại</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => String(item.classId)}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void loadGrades(true)}
            />
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <Ionicons
                name="school-outline"
                size={36}
                color={colors.textMuted}
              />
              <Text style={styles.hint}>Chưa đăng ký lớp học phần nào.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.card}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.code}>
                    {item.classCode}
                    {item.credits ? ` · ${item.credits} tín chỉ` : ''}
                  </Text>
                  <Text style={styles.name}>{item.className}</Text>
                  <Text style={styles.meta}>
                    {item.termName ? `${item.termName} · ` : ''}
                    Vắng {item.absentPeriods}/{item.totalPeriods} tiết (
                    {item.absentRate}%)
                  </Text>
                  {item.warningStatus !== 'safe' && (
                    <Text
                      style={{
                        marginTop: 4,
                        alignSelf: 'flex-start',
                        fontSize: 11,
                        fontWeight: '700',
                        paddingHorizontal: 8,
                        paddingVertical: 2,
                        borderRadius: 999,
                        color:
                          item.warningStatus === 'exam_banned'
                            ? '#C2413A'
                            : '#A56A00',
                        backgroundColor:
                          item.warningStatus === 'exam_banned'
                            ? '#FDEAE8'
                            : '#FFF3D8',
                      }}
                    >
                      {item.warningStatus === 'exam_banned'
                        ? 'Bị cấm thi (>20%)'
                        : 'Cảnh cáo chuyên cần'}
                    </Text>
                  )}
                </View>
                <View style={styles.finalBox}>
                  <Text style={styles.finalLabel}>Tổng kết</Text>
                  <Text style={styles.finalValue}>
                    {item.finalScore !== null ? item.finalScore : '—'}
                  </Text>
                  {item.letterGrade && (
                    <Text style={styles.letter}>{item.letterGrade}</Text>
                  )}
                </View>
              </View>

              <Text style={styles.meta}>
                {item.needsVerification ? 'Điểm cũ cần xác minh · ' : ''}
                {item.asOf
                  ? 'Cập nhật ' + new Date(item.asOf).toLocaleString('vi-VN')
                  : 'Chưa có dữ liệu thật'}
              </Text>
              {item.lessons.map((l) => (
                <Text key={l.externalId} style={styles.meta}>
                  {new Date(l.openAt).toLocaleDateString('vi-VN')} · {l.title} ·{' '}
                  {
                    {
                      present: 'Có mặt',
                      late: 'Muộn',
                      absent: 'Vắng',
                      excused: 'Có phép',
                      pending: 'Chờ duyệt',
                      unmarked: 'Chưa ghi nhận',
                    }[l.status]
                  }
                  {l.finalized ? '' : ' (chưa chốt)'}
                </Text>
              ))}
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${Math.min(100, Math.max(0, item.attendanceRate ?? 0))}%`,
                    },
                  ]}
                />
              </View>

              <View style={styles.scoresRow}>
                <View style={styles.scoreCell}>
                  <Text style={styles.scoreLabel}>Chuyên cần</Text>
                  <Text style={styles.scoreVal}>
                    {item.attendanceScore ?? '—'}
                  </Text>
                  <Text style={styles.scoreSub}>
                    {item.attendanceRate === null
                      ? '—'
                      : item.attendanceRate + '%'}
                  </Text>
                </View>
                <View style={styles.scoreCell}>
                  <Text style={styles.scoreLabel}>Giữa kỳ</Text>
                  <Text style={styles.scoreVal}>
                    {item.midtermScore !== null ? item.midtermScore : '—'}
                  </Text>
                </View>
                <View style={styles.scoreCell}>
                  <Text style={styles.scoreLabel}>Cuối kỳ</Text>
                  <Text style={styles.scoreVal}>
                    {item.finalExamScore !== null ? item.finalExamScore : '—'}
                  </Text>
                </View>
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
    paddingBottom: 14,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 4,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    color: DLU_GREEN,
  },
  title: { fontSize: 22, fontWeight: '700', color: colors.text },
  subtitle: { fontSize: 13, color: colors.textSecondary },
  kpiStrip: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#153B2A',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 8,
  },
  kpiCell: { flex: 1, alignItems: 'center', gap: 2 },
  kpiVal: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  kpiLabel: { fontSize: 11, color: '#BCD2C3' },
  kpiDivider: {
    width: 1,
    height: 28,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  list: { padding: 16, gap: 12 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  cardTop: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  code: { fontSize: 12, fontWeight: '700', color: DLU_GREEN },
  name: { fontSize: 16, fontWeight: '700', color: colors.text, marginTop: 2 },
  meta: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  finalBox: {
    alignItems: 'center',
    backgroundColor: '#E8F5E9',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minWidth: 74,
  },
  finalLabel: { fontSize: 11, color: DLU_GREEN },
  finalValue: { fontSize: 18, fontWeight: '700', color: DLU_GREEN },
  letter: { fontSize: 12, fontWeight: '700', color: colors.success },
  progressTrack: {
    height: 5,
    borderRadius: 999,
    backgroundColor: '#E1E8E3',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: DLU_GREEN,
    borderRadius: 999,
  },
  scoresRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
    gap: 8,
  },
  scoreCell: { flex: 1, alignItems: 'center', gap: 2 },
  scoreLabel: { fontSize: 12, color: colors.textSecondary },
  scoreVal: { fontSize: 15, fontWeight: '700', color: colors.text },
  scoreSub: { fontSize: 11, color: colors.textMuted },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 24,
  },
  hint: { fontSize: 13, color: colors.textSecondary },
  errorText: { fontSize: 14, color: colors.danger, textAlign: 'center' },
  retryBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: DLU_GREEN,
  },
  retryText: { color: '#FFFFFF', fontWeight: '600' },
});
