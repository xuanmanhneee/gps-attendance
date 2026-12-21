import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/ui/app-text';
import { TextInput } from '@/components/ui/app-text-input';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { MyAttendanceSessionResponse } from '@gps-attendance/shared';

import { AttendanceAPI } from '../../api/attendance.api';
import { DluWatermarkBackground } from '../../components/dlu-watermark-background';
import { COLORS } from '../../constants/theme';
import { useAuth } from '../../context/auth-context';
import { subscribeSearchTabActivation } from '../../utils/search-tab-events';

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('vi-VN')
    .trim();
}

function courseTitle(session: MyAttendanceSessionResponse): string {
  const course = session.courseSection?.course;
  if (course) return `${course.code} · ${course.name}`;
  return session.courseSection?.code ?? session.title;
}

function locationTitle(session: MyAttendanceSessionResponse): string {
  const room = session.location?.room?.code
    ? `Phòng ${session.location.room.code}`
    : null;
  const building = session.location?.building?.code
    ? `Tòa ${session.location.building.code}`
    : null;
  return [room, building].filter(Boolean).join(' · ') || 'Chưa có thông tin phòng';
}

function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '--:--';
  return date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export default function SearchTabScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { token } = useAuth();
  const [sessions, setSessions] = useState<MyAttendanceSessionResponse[]>([]);
  const [query, setQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSearchVisible, setIsSearchVisible] = useState(false);

  useEffect(
    () =>
      subscribeSearchTabActivation(() => {
        setIsSearchVisible(true);
      }),
    [],
  );

  const loadSessions = useCallback(async (refresh = false) => {
    if (!token) {
      setSessions([]);
      setIsLoading(false);
      return;
    }
    if (refresh) setIsRefreshing(true);
    try {
      const response = await AttendanceAPI.getSessions(token, refresh);
      if (response.success) setSessions(response.data);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const results = useMemo(() => {
    const normalizedQuery = normalizeText(query);
    if (!normalizedQuery) return sessions;
    return sessions.filter((session) =>
      normalizeText(
        [
          courseTitle(session),
          session.title,
          locationTitle(session),
          formatTime(session.openAt),
          formatTime(session.closeAt),
        ].join(' '),
      ).includes(normalizedQuery),
    );
  }, [query, sessions]);

  if (isLoading) {
    return (
      <DluWatermarkBackground style={[styles.loading, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </DluWatermarkBackground>
    );
  }

  return (
    <DluWatermarkBackground style={styles.screen}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 10) }]}>
        <Text style={styles.title}>TÌM KIẾM</Text>
      </View>
      {isSearchVisible ? (
        <View style={styles.searchRow}>
          <MaterialCommunityIcons name="magnify" size={20} color="#5D7063" />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Tìm môn, phòng hoặc giờ"
            placeholderTextColor="#9CA3AF"
            style={styles.searchInput}
            returnKeyType="search"
            autoFocus
          />
          {query.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Xóa nội dung tìm kiếm"
              onPress={() => setQuery('')}
            >
              <MaterialCommunityIcons name="close-circle-outline" size={19} color="#7C8D81" />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <FlatList
        data={results}
        keyExtractor={(item) => String(item.id)}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void loadSessions(true)}
            tintColor={COLORS.primary}
          />
        }
        contentContainerStyle={[
          styles.list,
          { paddingBottom: Math.max(insets.bottom, 12) + 12 },
        ]}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={
          <View style={styles.empty}>
            <MaterialCommunityIcons name="magnify" size={34} color="#7C8D81" />
            <Text style={styles.emptyText}>Không tìm thấy phiên phù hợp.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push({
                pathname: '/attendance/[id]',
                params: { id: String(item.id) },
              })
            }
            style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
          >
            <View style={styles.cardIcon}>
              <MaterialCommunityIcons name="school-outline" size={21} color={COLORS.primary} />
            </View>
            <View style={styles.cardInfo}>
              <Text style={styles.cardTitle} numberOfLines={1}>
                {courseTitle(item)}
              </Text>
              <Text style={styles.cardMeta} numberOfLines={1}>
                {locationTitle(item)}
              </Text>
              <Text style={styles.cardMeta} numberOfLines={1}>
                {formatTime(item.openAt)} – {formatTime(item.closeAt)}
              </Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={21} color="#7C8D81" />
          </Pressable>
        )}
      />
    </DluWatermarkBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F6FAF7' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F6FAF7' },
  header: { paddingHorizontal: 16, paddingBottom: 8 },
  title: { color: '#18382A', fontSize: 24, fontWeight: '700', letterSpacing: 0.6 },
  searchRow: {
    height: 42,
    marginHorizontal: 14,
    marginBottom: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#DDE9E0',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: { flex: 1, color: '#18382A', fontSize: 13, paddingVertical: 6 },
  list: { paddingHorizontal: 14 },
  separator: { height: 9 },
  card: {
    minHeight: 82,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DDE9E0',
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  cardPressed: { opacity: 0.78 },
  cardIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E9F4ED',
  },
  cardInfo: { flex: 1, minWidth: 0, gap: 3 },
  cardTitle: { color: '#18382A', fontSize: 13, fontWeight: '700' },
  cardMeta: { color: '#5D7063', fontSize: 12 },
  empty: { alignItems: 'center', paddingTop: 60, gap: 8 },
  emptyText: { color: '#5D7063', fontSize: 13 },
});
