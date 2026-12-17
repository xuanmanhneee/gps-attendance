import { DeviceKeyUnavailable } from '../../modules/integrity';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type {
  AttendanceCheckInReason,
  MyAttendanceSessionResponse,
  ParticipantSessionStatus,
} from '@gps-attendance/attendance-client';
import {
  canCheckIn,
  getParticipantSessionStatus,
} from '@gps-attendance/attendance-client';
import { isRetryableApiError } from '@gps-attendance/shared';

import { attendanceApi } from '../../api/attendance.api';
import { useAuth } from '../../context/auth-context';
import { useLiveNotifications } from '../../context/notification-live-context';
import { useNow } from '../../hooks/use-now';
import {
  getCurrentLocation,
  LocationPermissionError,
} from '../../services/location';
import { appAlert } from '../../utils/app-alert';
import {
  assessGeofence,
  haversineDistanceMeters,
} from '../../utils/geofence-assessment';
import { colors } from '../../../theme';

type SessionFilter = 'all' | 'active' | 'history';

function getParticipantSessionStatusLabel(status: ParticipantSessionStatus): string {
  switch (status) {
    case 'pending':
      return 'Chưa mở';

    case 'absent':
      return 'Chưa điểm danh';

    case 'present':
      return 'Đã điểm danh';

    case 'late':
      return 'Đi trễ';

    case 'excused':
      return 'Có phép';

    case 'review':
      return 'Đang xét duyệt';

    case 'locked':
      return 'Đã chốt';

    case 'closed':
      return 'Đã kết thúc';

    case 'cancelled':
      return 'Đã huỷ';
  }
}

function getCheckInButtonLabel(status: ParticipantSessionStatus): string {
  switch (status) {
    case 'absent':
      return 'Điểm danh ngay';

    case 'pending':
      return 'Chưa mở';

    case 'closed':
      return 'Đã kết thúc';

    case 'cancelled':
      return 'Đã huỷ';

    case 'present':
    case 'late':
    case 'excused':
      return 'Đã điểm danh';

    case 'review':
      return 'Đang xét duyệt';

    case 'locked':
      return 'Đã chốt';
  }
}

function getCheckInFailureMessage(reasons: AttendanceCheckInReason[]): string {
  return reasons
    .map((reason) => {
      switch (reason) {
        case 'OUT_OF_RANGE':
          return 'Bạn đang ở ngoài phạm vi điểm danh.';

        case 'MOCK_LOCATION':
          return 'Vị trí hiện tại có dấu hiệu là vị trí giả.';

        case 'LOW_CONFIDENCE_SCORE':
          return 'Độ tin cậy của vị trí quá thấp.';

        case 'INVALID_LOCATION_TIMESTAMP':
          return 'Dữ liệu vị trí không còn hợp lệ. Vui lòng thử lại.';

        case 'LOW_ACCURACY':
          return 'Độ chính xác GPS thấp. Hãy ra nơi thoáng hơn rồi thử lại.';

        case 'DEVICE_SHARED':
          return 'Thiết bị này từng được dùng cho tài khoản khác.';

        case 'INTEGRITY_UNAVAILABLE':
          return 'Thiết bị không xác minh được độ tin cậy.';

        case 'INTEGRITY_FAILED':
          return 'Thiết bị hoặc ứng dụng không vượt qua kiểm tra an toàn.';

        case 'UNCERTAIN_BOUNDARY':
          return 'Vị trí GPS ở sát ranh giới điểm danh.';
        case 'RISK_REVIEW':
        case 'DEVICE_UNVERIFIED':
          return 'Cần gặp người tổ chức để xác nhận.';
        case 'INVALID_DEVICE_PROOF':
          return 'Chữ ký thiết bị không hợp lệ.';
        case 'DEVICE_BLOCKED':
          return 'Thiết bị đã bị chặn.';
        case 'INVALID_QR':
          return 'Mã QR không hợp lệ.';

        case 'INVALID_CHALLENGE':
          return 'Phiên xác thực điểm danh đã hết hạn. Vui lòng thử lại.';

        case 'TOO_MANY_ATTEMPTS':
          return 'Bạn đã thử quá nhiều lần. Vui lòng chờ tối đa 2 phút rồi thử lại.';

        case 'DUPLICATE_DEVICE':
          return 'Thiết bị này đã được sử dụng để điểm danh.';
      }
    })
    .join('\n');
}

function showAlert(title: string, message: string) {
  appAlert(title, message);
}

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getStatusStyle(status: ParticipantSessionStatus) {
  switch (status) {
    case 'present':
      return {
        container: styles.statusPresent,
        text: styles.statusPresentText,
      };

    case 'late':
      return {
        container: styles.statusPending,
        text: styles.statusPendingText,
      };

    case 'excused':
      return {
        container: styles.statusAbsent,
        text: styles.statusAbsentText,
      };

    case 'absent':
    case 'review':
      return {
        container: styles.statusAbsent,
        text: styles.statusAbsentText,
      };

    case 'pending':
      return {
        container: styles.statusPending,
        text: styles.statusPendingText,
      };

    case 'closed':
    case 'locked':
      return {
        container: styles.statusClosed,
        text: styles.statusClosedText,
      };

    case 'cancelled':
      return {
        container: styles.statusClosed,
        text: styles.statusClosedText,
      };
  }
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { unreadCount } = useLiveNotifications();
  const [sessions, setSessions] = useState<MyAttendanceSessionResponse[]>([]);
  const [filter, setFilter] = useState<SessionFilter>('all');
  const [myCoords, setMyCoords] = useState<{
    latitude: number;
    longitude: number;
    accuracy: number;
  } | null>(null);
  const [locating, setLocating] = useState(false);

  const refreshLocation = useCallback(async () => {
    setLocating(true);
    try {
      const loc = await getCurrentLocation();
      setMyCoords({
        latitude: loc.latitude,
        longitude: loc.longitude,
        accuracy: loc.accuracy,
      });
    } catch {
      // Không chặn màn hình nếu người dùng chưa cấp quyền GPS
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    void refreshLocation();
  }, [refreshLocation]);

  const filteredSessions = useMemo(() => {
    if (filter === 'active') {
      return sessions.filter((s) => {
        const st = getParticipantSessionStatus(s);
        return st === 'absent' || st === 'pending' || st === 'review';
      });
    }
    if (filter === 'history') {
      return sessions.filter((s) => {
        const st = getParticipantSessionStatus(s);
        return (
          st === 'present' ||
          st === 'late' ||
          st === 'excused' ||
          st === 'closed' ||
          st === 'locked' ||
          st === 'cancelled'
        );
      });
    }
    return sessions;
  }, [sessions, filter]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [reviewSessionId, setReviewSessionId] = useState<number | null>(null);
  const [checkingInId, setCheckingInId] = useState<number | null>(null);

  // Mốc thời gian của các phiên: useNow re-render đúng lúc đồng hồ đi qua
  // openAt/closeAt (và khi app trở lại foreground).
  const boundaries = useMemo(
    () => sessions.flatMap((session) => [session.openAt, session.closeAt]),
    [sessions],
  );
  const now = useNow(boundaries);
  const syncedAtRef = useRef(now);

  const fetchSessions = useCallback(async () => {
    setSessions(await attendanceApi.getSessions());
  }, []);

  const loadSessions = useCallback(async () => {
    try {
      await fetchSessions();
    } catch (error) {
      Alert.alert(
        'Lỗi',
        isRetryableApiError(error)
          ? error.message
          : 'Không tải được danh sách phiên điểm danh',
      );
    }
  }, [fetchSessions]);

  useEffect(() => {
    loadSessions().finally(() => {
      setLoading(false);
    });
  }, [loadSessions]);

  // Trạng thái phiên (pending/open/closed) do server tính theo giờ của server,
  // nên khi qua mốc openAt/closeAt phải hỏi lại server — không tự tính ở client
  // để tránh lệch giờ máy và lặp lại đúng loại logic đã gây bug 'cancelled'.
  useEffect(() => {
    if (syncedAtRef.current === now) {
      return;
    }

    syncedAtRef.current = now;

    // Đồng bộ nền: lỗi mạng ở đây không alert vì người dùng không chủ động gọi.
    void fetchSessions().catch(() => {});
  }, [now, fetchSessions]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);

    try {
      await loadSessions();
    } finally {
      setRefreshing(false);
    }
  }, [loadSessions]);

  const handleCheckIn = useCallback(
    async (sessionId: number) => {
      if (checkingInId !== null) {
        return;
      }

      setCheckingInId(sessionId);

      try {
        const result = await attendanceApi.checkIn(sessionId, undefined, reviewSessionId === sessionId);
        if (result.status === 'ACTION_REQUIRED') {
          setReviewSessionId(sessionId);
          showAlert('Cần xác nhận', getCheckInFailureMessage(result.reasons) + '\nBạn có thể gửi yêu cầu xét duyệt và gặp người tổ chức.');
          return;
        }
        setReviewSessionId(null);
        if (result.status === 'REVIEW') {
          showAlert('Đã gửi yêu cầu', 'Vui lòng gặp người tổ chức để được xét duyệt.');
          return;
        }

        if (result.status === 'VALID') {
          setSessions((current) =>
            current.map((session) => {
              if (session.id !== sessionId) {
                return session;
              }

              return {
                ...session,
                myAttendance: {
                  ...session.myAttendance,
                  status: 'present',
                  checkedInAt: new Date().toISOString(),
                },
              };
            }),
          );

          showAlert('Điểm danh thành công', 'Bạn đã được ghi nhận điểm danh.');

          return;
        }

        showAlert(
          'Điểm danh thất bại',
          getCheckInFailureMessage(result.reasons),
        );
      } catch (error) {
        if (error instanceof DeviceKeyUnavailable) {
          showAlert('Cần ứng dụng hỗ trợ ký điểm danh', 'Hãy dùng bản cài Android hoặc iOS có khóa thiết bị. Expo Go không hỗ trợ ký điểm danh.');
        } else if (error instanceof LocationPermissionError) {
          showAlert(
            'Chưa có quyền vị trí',
            'Vui lòng cấp quyền truy cập vị trí để điểm danh.',
          );
        } else if (isRetryableApiError(error)) {
          showAlert('Điểm danh chưa được ghi nhận', error.message);
        } else {
          showAlert('Điểm danh thất bại', 'Không thể thực hiện điểm danh.');
        }
      } finally {
        setCheckingInId(null);
      }
    },
    [checkingInId, reviewSessionId],
  );

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <View style={styles.loadingIcon}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>

        <Text style={styles.loadingTitle}>Đang tải</Text>

        <Text style={styles.loadingText}>
          Đang lấy danh sách phiên điểm danh...
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={filteredSessions}
        keyExtractor={(session) => String(session.id)}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.primary}
          />
        }
        ListHeaderComponent={
          <>
          <LinearGradient
            colors={[colors.primary, colors.primaryDark]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[
              styles.heroHeader,
              { paddingTop: Math.max(insets.top, 14) + 12 },
            ]}
          >
            <View style={styles.heroTopRow}>
              <View style={styles.heroBrandRow}>
                <View style={styles.heroBrandPill}>
                  <Ionicons name="location" size={12} color="#FDE68A" />
                  <Text style={styles.heroBrandText}>Dlu Attendance</Text>
                </View>
                <Text style={styles.heroGreeting} numberOfLines={1}>
                  Xin chào, {user?.fullname ?? 'Sinh viên'}
                </Text>
                <Text style={styles.heroSubtitle}>
                  Điểm danh GPS nhanh chóng & chính xác
                </Text>
              </View>

              <Pressable
                onPress={() => router.push('/notifications')}
                style={styles.bellButton}
                accessibilityLabel="Thông báo"
              >
                <Ionicons
                  name="notifications-outline"
                  size={22}
                  color="#FFFFFF"
                />
                {unreadCount > 0 && (
                  <View style={styles.bellBadge}>
                    <Text style={styles.bellBadgeText}>
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </Text>
                  </View>
                )}
              </Pressable>
            </View>

            <View style={styles.heroStatsRow}>
              <View style={styles.heroStatChip}>
                <Text style={styles.heroStatValue}>
                  {
                    sessions.filter(
                      (s) => getParticipantSessionStatus(s) === 'absent',
                    ).length
                  }
                </Text>
                <Text style={styles.heroStatLabel}>Đang mở</Text>
              </View>
              <View style={styles.heroStatChip}>
                <Text style={styles.heroStatValue}>
                  {
                    sessions.filter((s) => {
                      const st = getParticipantSessionStatus(s);
                      return st === 'present' || st === 'late';
                    }).length
                  }
                </Text>
                <Text style={styles.heroStatLabel}>Đã điểm danh</Text>
              </View>
              <View style={styles.heroStatChip}>
                <Text style={styles.heroStatValue}>{sessions.length}</Text>
                <Text style={styles.heroStatLabel}>Tổng phiên</Text>
              </View>
            </View>
          </LinearGradient>

          <View style={styles.filterToolbar}>
            <View style={styles.filterPills}>
              {(
                [
                  ['all', 'Tất cả'],
                  ['active', 'Đang mở'],
                  ['history', 'Lịch sử'],
                ] as const
              ).map(([key, label]) => (
                <Pressable
                  key={key}
                  onPress={() => setFilter(key)}
                  style={[
                    styles.filterPill,
                    filter === key && styles.filterPillActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      filter === key && styles.filterPillTextActive,
                    ]}
                  >
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable
              onPress={() => void refreshLocation()}
              disabled={locating}
              style={styles.gpsChip}
            >
              <Ionicons
                name="navigate-outline"
                size={13}
                color={colors.primary}
              />
              <Text style={styles.gpsChipText}>
                {locating ? 'Đang định vị…' : myCoords ? 'Cập nhật GPS' : 'Lấy GPS'}
              </Text>
            </Pressable>
          </View>
          </>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Text style={styles.emptyIconText}>✓</Text>
            </View>

            <Text style={styles.emptyTitle}>Không có phiên điểm danh</Text>

            <Text style={styles.emptyText}>
              Hiện tại bạn chưa tham gia phiên điểm danh nào.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const status = getParticipantSessionStatus(item);
          const isCheckInAllowed = canCheckIn(status, item.status);
          const isCheckingIn = checkingInId === item.id;
          const statusStyle = getStatusStyle(status);
          const sessionGeo = item as MyAttendanceSessionResponse & {
            latitude?: number;
            longitude?: number;
            radius?: number;
          };
          const distanceMeters =
            myCoords &&
            typeof sessionGeo.latitude === 'number' &&
            typeof sessionGeo.longitude === 'number'
              ? haversineDistanceMeters(
                  myCoords.latitude,
                  myCoords.longitude,
                  sessionGeo.latitude,
                  sessionGeo.longitude,
                )
              : null;
          const radiusMeters =
            typeof sessionGeo.radius === 'number' ? sessionGeo.radius : 100;
          const geofence = assessGeofence(
            distanceMeters,
            radiusMeters,
            myCoords?.accuracy ?? null,
          );

          return (
            <View style={styles.card}>
              <View style={styles.cardTop}>
                <View style={styles.cardTitleContainer}>
                  <Text style={styles.title} numberOfLines={2}>
                    {item.title}
                  </Text>
                </View>

                <View style={[styles.statusBadge, statusStyle.container]}>
                  <Text style={[styles.statusText, statusStyle.text]}>
                    {getParticipantSessionStatusLabel(status)}
                  </Text>
                </View>
              </View>

              {isCheckInAllowed && distanceMeters !== null && (
                <View
                  style={[
                    styles.geofencePill,
                    geofence.status === 'inside'
                      ? styles.geofenceInside
                      : styles.geofenceOutside,
                  ]}
                >
                  <Ionicons
                    name={
                      geofence.status === 'inside'
                        ? 'checkmark-circle'
                        : 'alert-circle'
                    }
                    size={14}
                    color={
                      geofence.status === 'inside'
                        ? colors.success
                        : colors.danger
                    }
                  />
                  <Text
                    style={[
                      styles.geofenceText,
                      {
                        color:
                          geofence.status === 'inside'
                            ? colors.success
                            : colors.danger,
                      },
                    ]}
                  >
                    {geofence.status === 'inside'
                      ? `Trong phạm vi · cách ${distanceMeters}m / ${radiusMeters}m`
                      : `Ngoài phạm vi · cách ${distanceMeters}m / ${radiusMeters}m`}
                    {geofence.nearBoundary ? ' (sát biên GPS)' : ''}
                  </Text>
                </View>
              )}

              {item.myAttendance?.checkedInAt && (
                <Text style={styles.checkedInMeta}>
                  Đã ghi nhận lúc {formatTime(item.myAttendance.checkedInAt)}
                </Text>
              )}

              <View style={styles.divider} />

              <View style={styles.timeRow}>
                <View style={styles.timeItem}>
                  <Text style={styles.timeLabel}>MỞ CỬA</Text>

                  <Text style={styles.timeValue}>
                    {formatTime(item.openAt)}
                  </Text>
                </View>

                <View style={styles.timeArrow}>
                  <Text style={styles.arrowText}>→</Text>
                </View>

                <View style={styles.timeItem}>
                  <Text style={styles.timeLabel}>ĐÓNG CỬA</Text>

                  <Text style={styles.timeValue}>
                    {formatTime(item.closeAt)}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                activeOpacity={0.8}
                style={[
                  styles.button,
                  (!isCheckInAllowed || isCheckingIn) && styles.buttonDisabled,
                ]}
                disabled={!isCheckInAllowed || isCheckingIn}
                onPress={() => handleCheckIn(item.id)}
              >
                {isCheckingIn ? (
                  <>
                    <ActivityIndicator color="#FFFFFF" />

                    <Text style={styles.buttonText}>Đang điểm danh...</Text>
                  </>
                ) : (
                  <Text style={styles.buttonText}>
                    {reviewSessionId === item.id && isCheckInAllowed ? 'Gửi yêu cầu xét duyệt' : getCheckInButtonLabel(status)}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },

  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    paddingHorizontal: 32,
  },

  loadingIcon: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryLight,
    marginBottom: 16,
  },

  loadingTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 6,
  },

  loadingText: {
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
  },

  list: {
    paddingHorizontal: 16,
    paddingTop: 0,
    paddingBottom: 32,
    flexGrow: 1,
  },

  heroHeader: {
    marginHorizontal: -16,
    marginBottom: 18,
    paddingHorizontal: 20,
    paddingBottom: 20,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    shadowColor: '#003B1F',
    shadowOpacity: 0.16,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },

  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },

  heroBrandRow: {
    flex: 1,
  },

  heroBrandPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    marginBottom: 8,
  },

  heroBrandText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
  },

  heroGreeting: {
    fontSize: 22,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.3,
  },

  heroSubtitle: {
    marginTop: 4,
    fontSize: 13,
    color: 'rgba(255,255,255,0.82)',
  },

  bellButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },

  bellBadge: {
    position: 'absolute',
    top: 5,
    right: 5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: colors.primaryDark,
  },

  bellBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },

  heroStatsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },

  heroStatChip: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },

  heroStatValue: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
  },

  heroStatLabel: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },

  filterToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 14,
  },

  filterPills: {
    flexDirection: 'row',
    gap: 6,
  },

  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },

  filterPillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },

  filterPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
  },

  filterPillTextActive: {
    color: '#FFFFFF',
  },

  gpsChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.primaryLight,
  },

  gpsChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },

  geofencePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },

  geofenceInside: {
    backgroundColor: colors.successLight,
  },

  geofenceOutside: {
    backgroundColor: colors.dangerLight,
  },

  geofenceText: {
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },

  checkedInMeta: {
    marginTop: 8,
    fontSize: 12,
    fontWeight: '600',
    color: colors.success,
  },

  card: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.border,

    shadowColor: '#002E18',
    shadowOffset: {
      width: 0,
      height: 3,
    },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },

  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },

  cardTitleContainer: {
    flex: 1,
    paddingRight: 4,
  },

  title: {
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '700',
    color: colors.text,
  },

  statusBadge: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },

  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },

  statusPresent: {
    backgroundColor: colors.successLight,
  },

  statusPresentText: {
    color: colors.success,
  },

  statusAbsent: {
    backgroundColor: colors.primaryLight,
  },

  statusAbsentText: {
    color: colors.primaryDark,
  },

  statusPending: {
    backgroundColor: colors.warningLight,
  },

  statusPendingText: {
    color: colors.warning,
  },

  statusClosed: {
    backgroundColor: '#F0F2F0',
  },

  statusClosedText: {
    color: colors.textSecondary,
  },

  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 16,
  },

  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  timeItem: {
    flex: 1,
  },

  timeLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.5,
    marginBottom: 4,
  },

  timeValue: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },

  timeArrow: {
    paddingHorizontal: 12,
  },

  arrowText: {
    fontSize: 18,
    color: colors.textMuted,
  },

  button: {
    marginTop: 18,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,

    shadowColor: colors.primaryDark,
    shadowOffset: {
      width: 0,
      height: 3,
    },
    shadowOpacity: 0.18,
    shadowRadius: 5,
    elevation: 2,
  },

  buttonDisabled: {
    backgroundColor: colors.disabled,
    shadowOpacity: 0,
    elevation: 0,
  },

  buttonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },

  empty: {
    flex: 1,
    minHeight: 400,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 30,
  },

  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryLight,
    marginBottom: 18,
  },

  emptyIconText: {
    fontSize: 32,
    fontWeight: '700',
    color: colors.primaryDark,
  },

  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 7,
  },

  emptyText: {
    fontSize: 14,
    lineHeight: 21,
    color: colors.textSecondary,
    textAlign: 'center',
  },
});
