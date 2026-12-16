import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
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
import { lmsMobileApi, type MobileCourseGrade } from '../../api/lms.api';

export default function GradesScreen() {
  const [items, setItems] = useState<MobileCourseGrade[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadGrades = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await lmsMobileApi.getMyGrades();
      setItems(data);
      setError(null);
    } catch (reason) {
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

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Học phần & Điểm số</Text>
        <Text style={styles.subtitle}>
          Chuyên cần (10%) · Giữa kỳ (30%) · Cuối kỳ (60%)
        </Text>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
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
                  {item.termName && (
                    <Text style={styles.meta}>{item.termName}</Text>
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

              <View style={styles.scoresRow}>
                <View style={styles.scoreCell}>
                  <Text style={styles.scoreLabel}>Chuyên cần</Text>
                  <Text style={styles.scoreVal}>{item.attendanceScore}</Text>
                  <Text style={styles.scoreSub}>{item.attendanceRate}%</Text>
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
    paddingTop: 20,
    paddingBottom: 14,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 4,
  },
  title: { fontSize: 22, fontWeight: '700', color: colors.text },
  subtitle: { fontSize: 13, color: colors.textSecondary },
  list: { padding: 16, gap: 12 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 12,
  },
  cardTop: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  code: { fontSize: 12, fontWeight: '700', color: colors.primaryDark },
  name: { fontSize: 16, fontWeight: '700', color: colors.text, marginTop: 2 },
  meta: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  finalBox: {
    alignItems: 'center',
    backgroundColor: colors.primaryLight,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minWidth: 74,
  },
  finalLabel: { fontSize: 11, color: colors.primaryDark },
  finalValue: { fontSize: 18, fontWeight: '700', color: colors.primaryDark },
  letter: { fontSize: 12, fontWeight: '700', color: colors.success },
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  hint: { fontSize: 13, color: colors.textSecondary },
  errorText: { fontSize: 14, color: colors.danger, textAlign: 'center' },
  retryBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: colors.primary,
  },
  retryText: { color: '#FFFFFF', fontWeight: '600' },
});
