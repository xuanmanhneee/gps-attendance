import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/ui/app-text';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AttendanceAPI, type AttendanceSession } from '../../api/attendance.api';
import { DluWatermarkBackground } from '../../components/dlu-watermark-background';
import { COLORS } from '../../constants/theme';
import { getCurrentPlatformCapabilities } from '../../constants/platform-capabilities';
import { useAuth } from '../../context/auth-context';
import {
  AnimatedEntrance,
  AnimatedPulseDot,
  AnimatedScalePressable,
} from '../../components/ui/animated-effects';
import {
  getBluetoothState,
  requestBluetoothPermissions,
  startAttendanceBeacon,
  stopAttendanceBeacon,
  subscribeBluetoothState,
  type BluetoothState,
} from '../../services/ble-attendance';

const REFRESH_INTERVAL_MS = 25_000;

export default function BleBroadcastScreen() {
  const { token, user } = useAuth();
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [bluetoothState, setBluetoothState] =
    useState<BluetoothState>('Unknown');
  const [isLoading, setIsLoading] = useState(true);
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const refreshTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const refreshInProgress = useRef(false);

  const stopBroadcast = useCallback(async () => {
    if (refreshTimer.current) {
      clearInterval(refreshTimer.current);
      refreshTimer.current = null;
    }
    await stopAttendanceBeacon();
    setIsBroadcasting(false);
  }, []);

  const loadSessions = useCallback(async () => {
    if (!token || (user?.role !== 'organizer' && user?.role !== 'admin')) {
      setSessions([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const response = await AttendanceAPI.getCreatedSessions(token);
      if (!response.success) {
        throw new Error(response.message || 'Không tải được phiên điểm danh.');
      }
      const openBleSessions = response.data.filter(
        (session) =>
          session.status === 'open' &&
          session.bleVerificationMode !== 'DISABLED',
      );
      setSessions(openBleSessions);
      setSelectedSessionId((current) =>
        openBleSessions.some((session) => session.id === current)
          ? current
          : (openBleSessions[0]?.id ?? null),
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Không tải được phiên điểm danh.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [token, user?.role]);

  const refreshBeacon = useCallback(
    async (sessionId: number) => {
      if (!token) throw new Error('Phiên đăng nhập đã hết hạn.');
      const response = await AttendanceAPI.getBleBeaconToken(sessionId, token);
      if (!response.success) {
        throw new Error(response.message || 'Không cấp được token BLE.');
      }
      await startAttendanceBeacon(response.data);
    },
    [token],
  );

  const startBroadcast = useCallback(async () => {
    if (Platform.OS === 'web') {
      setErrorMessage(
        'Phát BLE cần ứng dụng native Android/iOS. Trên web, hãy dùng điểm danh GPS/QR.',
      );
      return;
    }
    if (!selectedSessionId) return;
    setErrorMessage(null);
    setIsLoading(true);
    try {
      const currentBluetoothState = await getBluetoothState();
      setBluetoothState(currentBluetoothState);
      if (currentBluetoothState === 'NativeModuleUnavailable') {
        throw new Error(
          'Bản app hiện tại chưa chứa native BLE module. Hãy cài APK Android được build sau khi thêm BLE.',
        );
      }
      if (currentBluetoothState === 'Unsupported') {
        throw new Error('Thiết bị này không có bộ điều hợp BLE.');
      }
      if (!(await requestBluetoothPermissions(true))) {
        throw new Error('Bluetooth permission was not granted.');
      }
      await refreshBeacon(selectedSessionId);
      setIsBroadcasting(true);
      refreshTimer.current = setInterval(() => {
        if (refreshInProgress.current) return;
        refreshInProgress.current = true;
        void refreshBeacon(selectedSessionId)
          .catch(async (error: unknown) => {
            setErrorMessage(
              error instanceof Error
                ? error.message
                : 'Không thể làm mới tín hiệu BLE.',
            );
            await stopBroadcast();
          })
          .finally(() => {
            refreshInProgress.current = false;
          });
      }, REFRESH_INTERVAL_MS);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Không thể phát tín hiệu BLE.',
      );
      await stopAttendanceBeacon();
    } finally {
      setIsLoading(false);
    }
  }, [refreshBeacon, selectedSessionId, stopBroadcast]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    let active = true;
    void getBluetoothState()
      .then((state) => {
        if (active) setBluetoothState(state);
      })
      .catch((error: unknown) => {
        if (active) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'Không đọc được trạng thái Bluetooth.',
          );
        }
      });
    const subscription = subscribeBluetoothState(setBluetoothState);
    return () => {
      active = false;
      subscription?.remove();
    };
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void stopBroadcast();
    });
    return () => subscription.remove();
  }, [stopBroadcast]);

  useFocusEffect(
    useCallback(
      () => () => {
        void stopBroadcast();
      },
      [stopBroadcast],
    ),
  );

  useEffect(
    () => () => {
      void stopBroadcast();
    },
    [stopBroadcast],
  );

  const selectedSession = sessions.find(
    (session) => session.id === selectedSessionId,
  );
  const capabilities = getCurrentPlatformCapabilities();
  const bleBroadcastBlockedReason = !capabilities.bleBroadcast.supported
    ? capabilities.bleBroadcast.reason
    : null;
  const stateLabel: Record<BluetoothState, string> = {
    PoweredOn: 'Đã bật',
    PoweredOff: 'Đang tắt',
    Unauthorized: 'Chưa cấp quyền',
    Unsupported: 'Thiết bị không hỗ trợ',
    NativeModuleUnavailable: 'Cần cài bản hỗ trợ BLE',
    Unknown: 'Đang kiểm tra',
  };

  return (
    <DluWatermarkBackground>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.container}>
      <AnimatedEntrance delay={0} duration={300} offsetY={10}>
        <View style={styles.header}>
          <Text style={styles.title}>Phát tín hiệu BLE</Text>
          <Text style={styles.subtitle}>
            {Platform.OS === 'web'
              ? 'BLE chỉ phát được trong ứng dụng native Android/iOS. Trên web, dùng điểm danh GPS/QR.'
              : 'Phát mã phiên xoay vòng 30 giây khi đang ở trong phòng học.'}
          </Text>
        </View>
      </AnimatedEntrance>

      <AnimatedEntrance delay={70} duration={320} offsetY={12}>
        <View style={styles.statusCard}>
          <MaterialCommunityIcons
            name="bluetooth"
            size={22}
            color={bluetoothState === 'PoweredOn' ? '#176B45' : '#B45309'}
          />
          <View style={styles.statusText}>
            <Text style={styles.statusLabel}>Bluetooth</Text>
            <Text style={styles.statusValue}>
              {Platform.OS === 'web'
                ? 'Chỉ trên ứng dụng mobile'
                : stateLabel[bluetoothState]}
            </Text>
          </View>
          {bluetoothState === 'PoweredOn' || isBroadcasting ? (
            <AnimatedPulseDot color="#176B45" size={10} />
          ) : (
            <View style={[styles.statusDot, styles.statusOff]} />
          )}
        </View>
      </AnimatedEntrance>

      {isLoading && sessions.length === 0 ? (
        <ActivityIndicator color={COLORS.primary} />
      ) : sessions.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>Không có phiên đang mở</Text>
          <Text style={styles.emptyText}>
            Chỉ phiên BLE đang mở và có phòng được cấu hình tầng mới xuất hiện ở đây.
          </Text>
          <Pressable onPress={() => void loadSessions()} style={styles.secondaryButton}>
            <Text style={styles.secondaryButtonText}>Tải lại</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <Text style={styles.sectionTitle}>Chọn phiên</Text>
          {sessions.map((session, index) => {
            const selected = session.id === selectedSessionId;
            return (
              <AnimatedEntrance
                key={session.id}
                delay={100 + Math.min(index, 6) * 45}
                duration={280}
                offsetY={10}
              >
                <AnimatedScalePressable
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    if (isBroadcasting) return;
                    setSelectedSessionId(session.id);
                  }}
                  scaleTo={0.98}
                  style={[styles.sessionCard, selected && styles.sessionSelected]}
                >
                  <View style={styles.sessionInfo}>
                    <Text style={styles.sessionTitle}>{session.title}</Text>
                    <Text style={styles.sessionRoom}>
                      {session.location?.room
                        ? `${session.location.room.code} · Tầng ${session.location.room.floor ?? 'chưa cấu hình'}`
                        : 'Chưa gán phòng học'}
                    </Text>
                  </View>
                  <MaterialCommunityIcons
                    name={selected ? 'radiobox-marked' : 'radiobox-blank'}
                    size={21}
                    color={selected ? COLORS.primary : '#7C8D81'}
                  />
                </AnimatedScalePressable>
              </AnimatedEntrance>
            );
          })}

          <View style={styles.notice}>
            <MaterialCommunityIcons name="information-outline" size={18} color="#7C5A11" />
            <Text style={styles.noticeText}>
              {bleBroadcastBlockedReason
                ? `[${capabilities.runtimeLabel}] ${bleBroadcastBlockedReason}`
                : 'Giữ ứng dụng ở màn hình này trong lúc điểm danh. iOS ngừng quảng bá BLE khi ứng dụng ra nền.'}
            </Text>
          </View>

          {errorMessage && (
            <Text accessibilityRole="alert" style={styles.error}>
              {errorMessage}
            </Text>
          )}

          {isBroadcasting ? (
            <Pressable
              onPress={() => void stopBroadcast()}
              style={[styles.actionButton, styles.stopButton]}
            >
              <MaterialCommunityIcons name="stop-circle-outline" size={19} color="#FFFFFF" />
              <Text style={styles.actionText}>Dừng phát</Text>
            </Pressable>
          ) : (
            <Pressable
              disabled={
                !capabilities.bleBroadcast.supported ||
                !selectedSession ||
                isLoading
              }
              onPress={() => void startBroadcast()}
              style={[
                styles.actionButton,
                (!capabilities.bleBroadcast.supported ||
                  !selectedSession ||
                  isLoading) &&
                  styles.actionDisabled,
              ]}
            >
              {isLoading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <MaterialCommunityIcons name="bluetooth-connect" size={19} color="#FFFFFF" />
              )}
              <Text style={styles.actionText}>Bắt đầu phát</Text>
            </Pressable>
          )}
        </>
      )}
      </ScrollView>
    </DluWatermarkBackground>
  );
}

const styles = StyleSheet.create({
  scrollView: { flex: 1 },
  container: {
    flexGrow: 1,
    gap: 12,
    padding: 18,
    paddingTop: 32,
    backgroundColor: 'transparent',
  },
  header: { gap: 5, marginBottom: 4 },
  title: { color: COLORS.text.primary, fontSize: 22, fontWeight: '800' },
  subtitle: { color: COLORS.text.secondary, fontSize: 13, lineHeight: 19 },
  statusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DDE9E0',
  },
  statusText: { flex: 1, gap: 2 },
  statusLabel: { color: '#5D7063', fontSize: 12 },
  statusValue: { color: COLORS.text.primary, fontSize: 14, fontWeight: '700' },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  statusOn: { backgroundColor: '#24784B' },
  statusOff: { backgroundColor: '#D97706' },
  sectionTitle: { marginTop: 8, color: COLORS.text.primary, fontSize: 15, fontWeight: '800' },
  sessionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DDE9E0',
  },
  sessionSelected: { borderColor: COLORS.primary, backgroundColor: '#E9F4ED' },
  sessionInfo: { flex: 1, gap: 4 },
  sessionTitle: { color: COLORS.text.primary, fontSize: 14, fontWeight: '700' },
  sessionRoom: { color: COLORS.text.secondary, fontSize: 12 },
  notice: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#FFF8E7',
  },
  noticeText: { flex: 1, color: '#705311', fontSize: 12, lineHeight: 17 },
  error: { color: '#B42318', fontSize: 13 },
  emptyCard: { gap: 8, padding: 16, borderRadius: 12, backgroundColor: '#FFFFFF' },
  emptyTitle: { color: COLORS.text.primary, fontSize: 15, fontWeight: '700' },
  emptyText: { color: COLORS.text.secondary, fontSize: 13, lineHeight: 19 },
  secondaryButton: { alignSelf: 'flex-start', marginTop: 4, paddingVertical: 8, paddingHorizontal: 12 },
  secondaryButtonText: { color: COLORS.primary, fontWeight: '700' },
  actionButton: {
    minHeight: 48,
    marginTop: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 11,
    backgroundColor: COLORS.primary,
  },
  stopButton: { backgroundColor: '#B42318' },
  actionDisabled: { opacity: 0.55 },
  actionText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
});
