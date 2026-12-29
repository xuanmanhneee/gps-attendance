import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Text } from '@/components/ui/app-text';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Device from 'expo-device';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Location from 'expo-location';
import * as Network from 'expo-network';
import type { MyAttendanceSessionResponse } from '@gps-attendance/shared';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { ApiRequestError } from '../../api/api';
import { AttendanceAPI, type ValidationResult } from '../../api/attendance.api';
import { AttendanceModal } from '../../components/attendance-modal';
import { PrivacyDisclosureModal } from '../../components/privacy-disclosure-modal';
import { DluLogo } from '../../components/dlu-logo';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { COLORS } from '../../constants/theme';
import { useAuth } from '../../context/auth-context';
import { checkDeviceSecurity } from '../../services/integrity';
import { buildCheckInPayload } from '../../services/attendance';
import {
  BLE_SCAN_DURATION_MS,
  requestBluetoothPermissions,
  scanAttendanceBeacon,
  subscribeBluetoothState,
  toBleSessionShortId,
  type BleScanResult,
  type BleScanStatus,
} from '../../services/ble-attendance';
import { useNow } from '../../hooks/use-now';
import {
  LocationAccuracyError,
  sanitizeLocationAccuracy,
} from '../../services/location';
import { appAlert } from '../../utils/app-alert';

const PRIVACY_DISCLOSURE_STORAGE_KEY = '@gps-attendance/privacy-disclosure-v1';

type Session = MyAttendanceSessionResponse;
type DeviceSetting = 'gps' | 'wifi' | 'app';
type CheckInState = 'completed' | 'review' | 'failed' | null;
type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];
type SessionWindowStatus = 'pending' | 'open' | 'closed' | 'cancelled';

function getSessionWindowStatus(
  session: Pick<Session, 'status' | 'openAt' | 'closeAt'>,
  now: number,
): SessionWindowStatus {
  if (session.status === 'cancelled') return 'cancelled';
  if (now < Date.parse(session.openAt)) return 'pending';
  if (now <= Date.parse(session.closeAt)) return 'open';
  return 'closed';
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Ngày chưa xác định';
  return date.toLocaleDateString('vi-VN', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatTime(value: string | null): string {
  if (!value) return 'Chưa điểm danh';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Chưa điểm danh';
  return date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function parseFloorNumber(value: string | null | undefined): number | null {
  if (!value) return null;
  const normalized = value.trim();
  const match =
    /^(-?\d+)$/.exec(normalized) ??
    /^floor\s*(-?\d+)$/i.exec(normalized) ??
    /^tầng\s*(-?\d+)$/i.exec(normalized);
  if (!match) return null;
  const floor = Number(match[1]);
  return Number.isInteger(floor) && floor >= -5 && floor <= 120
    ? floor
    : null;
}

function formatSessionArea(
  session: Session | null,
  floorOverride?: number | null,
): string | null {
  if (!session) return null;
  const parts: string[] = [];
  const building = session.location?.building;
  const room = session.location?.room;
  if (building) parts.push(`Tòa ${building.code || building.name}`);

  const floorValue =
    floorOverride === undefined ? room?.floor : floorOverride?.toString();
  if (floorValue) {
    const floorLabel = /^tầng\s*/i.test(floorValue)
      ? floorValue
      : /^floor\s*/i.test(floorValue)
        ? `Tầng ${floorValue.replace(/^floor\s*/i, '')}`
        : `Tầng ${floorValue}`;
    parts.push(floorLabel);
  }
  if (room) parts.push(`Phòng ${room.code || room.name}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

function getBleStatusPresentation(
  status: BleScanStatus,
  rssi: number | null,
  detectedFloor: number | null,
  expectedSession: Session,
  observedSession: Session | null,
) {
  const expectedArea = formatSessionArea(expectedSession) ?? 'phòng học đã chọn';
  const detectedArea = formatSessionArea(observedSession, detectedFloor) ??
    (detectedFloor === null ? 'khu vực khác' : `Tầng ${detectedFloor}`);

  switch (status) {
    case 'scanning':
      return {
        icon: 'bluetooth-audio' as const,
        message: 'Đang tìm tín hiệu lớp học...',
        detail: null,
        action: null,
        tone: 'warning' as const,
      };
    case 'detected':
      return {
        icon: 'bluetooth-connect' as const,
        message: `Đang nhận tín hiệu: ${detectedArea}`,
        detail: rssi === null ? 'Tín hiệu đạt ngưỡng' : `Tín hiệu mạnh · RSSI trung bình ${rssi} dBm`,
        action: null,
        tone: 'success' as const,
      };
    case 'wrong_floor':
      return {
        icon: 'map-marker-alert-outline' as const,
        message: `Tín hiệu BLE gần nhất ở ${detectedArea}`,
        detail: `Buổi học ở ${expectedArea}. Vui lòng di chuyển đến đúng tầng/phòng.`,
        action: 'Quét lại',
        tone: 'error' as const,
      };
    case 'session_mismatch':
      return {
        icon: 'map-marker-question-outline' as const,
        message: 'Tìm thấy beacon không thuộc phiên này',
        detail: `Beacon gần nhất: ${detectedArea}. Phiên cần điểm danh: ${expectedArea}.`,
        action: 'Quét lại',
        tone: 'warning' as const,
      };
    case 'weak_signal':
      return {
        icon: 'bluetooth-audio' as const,
        message: `Tín hiệu Bluetooth yếu tại ${detectedArea}`,
        detail: `Di chuyển lại gần beacon của ${expectedArea}.`,
        action: 'Quét lại',
        tone: 'warning' as const,
      };
    case 'powered_off':
      return {
        icon: 'bluetooth-off' as const,
        message: 'Bluetooth đang tắt',
        detail: 'Bật Bluetooth để nhận tín hiệu điểm danh trong lớp.',
        action: 'Mở cài đặt',
        tone: 'error' as const,
      };
    case 'permission_denied':
      return {
        icon: 'shield-alert-outline' as const,
        message: 'Ứng dụng thiếu quyền quét thiết bị ở gần',
        detail: 'Cấp quyền Bluetooth/Nearby devices để tìm tín hiệu lớp học.',
        action: 'Cấp quyền ngay',
        tone: 'error' as const,
      };
    case 'beacon_not_found':
      return {
        icon: 'bluetooth-audio' as const,
        message: 'Chưa tìm thấy tín hiệu điểm danh',
        detail: 'Hãy đến gần thiết bị phát của giảng viên rồi quét lại.',
        action: 'Quét lại',
        tone: 'warning' as const,
      };
    case 'unsupported':
      return {
        icon: 'bluetooth-off' as const,
        message: 'Thiết bị không hỗ trợ quét BLE',
        detail: 'Hãy dùng thiết bị có Bluetooth Low Energy.',
        action: null,
        tone: 'error' as const,
      };
    case 'unavailable':
      return {
        icon: 'alert-circle-outline' as const,
        message: 'BLE không khả dụng trong bản ứng dụng này',
        detail: 'Hãy cài bản ứng dụng Android có tích hợp mô-đun BLE.',
        action: null,
        tone: 'error' as const,
      };
    case 'scan_failed':
      return {
        icon: 'alert-circle-outline' as const,
        message: 'Không thể quét tín hiệu Bluetooth',
        detail: 'Thử quét lại hoặc dùng mã QR của lớp học.',
        action: 'Quét lại',
        tone: 'warning' as const,
      };
    case 'disabled':
      return {
        icon: 'bluetooth-off' as const,
        message: 'Phiên này không yêu cầu Bluetooth',
        detail: null,
        action: null,
        tone: 'neutral' as const,
      };
    case 'idle':
    default:
      return {
        icon: 'bluetooth-audio' as const,
        message: 'Chưa kiểm tra tín hiệu Bluetooth',
        detail: null,
        action: 'Quét tín hiệu',
        tone: 'neutral' as const,
      };
  }
}

function formatClock(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '--:--';
  return date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function getDistanceInMeters(
  latitude: number,
  longitude: number,
  targetLatitude: number,
  targetLongitude: number,
): number {
  const earthRadius = 6_371_000;
  const lat1 = (latitude * Math.PI) / 180;
  const lat2 = (targetLatitude * Math.PI) / 180;
  const deltaLat = ((targetLatitude - latitude) * Math.PI) / 180;
  const deltaLng = ((targetLongitude - longitude) * Math.PI) / 180;
  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;
  return Math.round(earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function InfoRow({
  icon,
  label,
  value,
  valueColor,
}: {
  icon: IconName;
  label: string;
  value: string;
  valueColor?: string;
}) {
  return (
    <View style={styles.infoRow}>
      <View style={styles.infoLabelGroup}>
        <MaterialCommunityIcons name={icon} size={16} color="#5D7063" />
        <Text style={styles.infoLabel}>{label}</Text>
      </View>
      <Text style={[styles.infoValue, valueColor ? { color: valueColor } : null]} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

export default function AttendanceSessionDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token, logout } = useAuth();
  const sessionId = Number(id);

  const [session, setSession] = useState<Session | null>(null);
  const [availableSessions, setAvailableSessions] = useState<Session[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [location, setLocation] = useState<Location.LocationObject | null>(null);
  const [gpsEnabled, setGpsEnabled] = useState<boolean | null>(null);
  const [locationPermissionGranted, setLocationPermissionGranted] = useState<boolean | null>(null);
  const [wifiConnected, setWifiConnected] = useState<boolean | null>(null);
  const [deviceSecurity, setDeviceSecurity] = useState<Awaited<ReturnType<typeof checkDeviceSecurity>> | null>(null);
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [bleScanStatus, setBleScanStatus] = useState<BleScanStatus>('idle');
  const [bleSignalRssi, setBleSignalRssi] = useState<number | null>(null);
  const [bleDetectedFloor, setBleDetectedFloor] = useState<number | null>(null);
  const [bleDetectedSessionShortId, setBleDetectedSessionShortId] = useState<string | null>(null);
  const [checkInState, setCheckInState] = useState<CheckInState>(null);
  const [checkInTime, setCheckInTime] = useState<string | null>(null);
  const [validationResult, setValidationResult] = useState<ValidationResult | null>(null);
  const [showResultModal, setShowResultModal] = useState(false);
  const pendingCheckInRef = useRef<{ sessionId: number; key: string } | null>(null);
  const [showPrivacyDisclosure, setShowPrivacyDisclosure] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState<boolean | null>(null);
  const pendingPermissionActionRef = useRef<(() => void | Promise<void>) | null>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [isQrScannerOpen, setIsQrScannerOpen] = useState(false);
  const [scannedQrToken, setScannedQrToken] = useState<string | null>(null);
  const qrScanHandled = useRef(false);
  const bleScanPromise = useRef<Promise<BleScanResult | undefined> | null>(null);
  const serverNow = useNow(
    session ? [session.openAt, session.closeAt] : [],
  );

  const loadSession = useCallback(async () => {
    if (!token || !Number.isInteger(sessionId) || sessionId <= 0) {
      setLoadError('Mã lớp điểm danh không hợp lệ.');
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);
      setLoadError(null);
      const response = await AttendanceAPI.getSessions(token);
      if (!response.success) {
        throw new Error(response.message || 'Không thể tải thông tin điểm danh.');
      }
      const sessions = Array.isArray(response.data) ? response.data : [];
      setAvailableSessions(sessions);
      const found = sessions.find(
        (item) => item.id === sessionId,
      );
      if (!found) {
        setLoadError('Không tìm thấy lớp điểm danh hoặc bạn không được phân vào lớp này.');
        setSession(null);
        return;
      }
      setSession(found);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 401) {
        await logout();
        router.replace('/login');
      } else {
        setLoadError(error instanceof Error ? error.message : 'Không thể tải thông tin điểm danh.');
      }
    } finally {
      setIsLoading(false);
    }
  }, [logout, router, sessionId, token]);

  const refreshDeviceReadiness = useCallback(async () => {
    let servicesEnabled = false;
    let permissionGranted = false;

    try {
      const [services, permission, security] = await Promise.all([
        Location.hasServicesEnabledAsync(),
        Location.getForegroundPermissionsAsync(),
        checkDeviceSecurity(),
      ]);
      servicesEnabled = services;
      permissionGranted = permission.granted;
      setGpsEnabled(services);
      setLocationPermissionGranted(permission.granted);
      setDeviceSecurity(security);
    } catch (error) {
      console.warn('Unable to read location readiness:', error);
      setGpsEnabled(null);
      setLocationPermissionGranted(null);
    }

    if (Platform.OS === 'web') {
      setWifiConnected(null);
    } else {
      try {
        const network = await Network.getNetworkStateAsync();
        setWifiConnected(
          network.type === Network.NetworkStateType.WIFI &&
            network.isConnected === true,
        );
      } catch (error) {
        console.warn('Unable to read Wi-Fi state:', error);
        setWifiConnected(null);
      }
    }

    if (servicesEnabled && permissionGranted) {
      try {
        const current = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        });
        setLocation(current);
      } catch (error) {
        console.warn('Unable to get current location:', error);
      }
    }
  }, []);

  const bleSessionId = session?.id;
  const bleVerificationMode = session?.bleVerificationMode;
  const bleRssiThreshold = session?.bleRssiThreshold ?? -75;
  const bleExpectedFloor = parseFloorNumber(session?.location?.room?.floor);

  const refreshBleStatus = useCallback((): Promise<BleScanResult | undefined> => {
    if (bleSessionId === undefined) return Promise.resolve(undefined);
    if (bleVerificationMode === 'DISABLED') {
      setBleScanStatus('disabled');
      setBleSignalRssi(null);
      setBleDetectedFloor(null);
      setBleDetectedSessionShortId(null);
      return Promise.resolve(undefined);
    }
    if (Platform.OS === 'web') {
      setBleScanStatus('unsupported');
      setBleSignalRssi(null);
      setBleDetectedFloor(null);
      setBleDetectedSessionShortId(null);
      return Promise.resolve(undefined);
    }
    if (bleScanPromise.current) return bleScanPromise.current;

    setBleScanStatus('scanning');
    setBleSignalRssi(null);
    setBleDetectedFloor(null);
    setBleDetectedSessionShortId(null);
    let scanPromise: Promise<BleScanResult | undefined> = Promise.resolve(undefined);
    scanPromise = (async () => {
      try {
        const result = await scanAttendanceBeacon(
          bleSessionId,
          BLE_SCAN_DURATION_MS,
          bleRssiThreshold,
          bleExpectedFloor ?? undefined,
        );
        setBleScanStatus(result.status);
        setBleSignalRssi(result.evidence.rssi ?? null);
        setBleDetectedFloor(result.evidence.floor ?? null);
        setBleDetectedSessionShortId(
          result.evidence.sessionShortId ?? null,
        );
        return result;
      } catch (error) {
        console.error('BLE scan failed:', error);
        setBleScanStatus('scan_failed');
        setBleSignalRssi(null);
        setBleDetectedFloor(null);
        setBleDetectedSessionShortId(null);
        return undefined;
      } finally {
        if (bleScanPromise.current === scanPromise) {
          bleScanPromise.current = null;
        }
      }
    })();
    bleScanPromise.current = scanPromise;
    return scanPromise;
  }, [
    bleExpectedFloor,
    bleRssiThreshold,
    bleSessionId,
    bleVerificationMode,
  ]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    void refreshDeviceReadiness();
    void refreshBleStatus();
    const networkSubscription = Platform.OS === 'web'
      ? null
      : Network.addNetworkStateListener((network) => {
          setWifiConnected(
            network.type === Network.NetworkStateType.WIFI &&
              network.isConnected === true,
          );
        });
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refreshDeviceReadiness();
        void refreshBleStatus();
      }
    });

    return () => {
      networkSubscription?.remove();
      appStateSubscription.remove();
    };
  }, [refreshBleStatus, refreshDeviceReadiness]);

  useEffect(() => {
    if (
      bleSessionId === undefined ||
      Platform.OS === 'web' ||
      bleVerificationMode === 'DISABLED'
    ) {
      return undefined;
    }
    const subscription = subscribeBluetoothState((state) => {
      if (state === 'PoweredOff') {
        setBleScanStatus('powered_off');
        setBleSignalRssi(null);
      } else if (state === 'Unauthorized') {
        setBleScanStatus('permission_denied');
        setBleSignalRssi(null);
      } else if (state === 'PoweredOn') {
        void refreshBleStatus();
      }
    });
    return () => subscription?.remove();
  }, [bleSessionId, bleVerificationMode, refreshBleStatus]);

  const openDeviceSettings = async (setting: DeviceSetting) => {
    try {
      if (Platform.OS === 'android' && setting === 'gps') {
        await IntentLauncher.startActivityAsync(
          IntentLauncher.ActivityAction.LOCATION_SOURCE_SETTINGS,
        );
        return;
      }
      if (Platform.OS === 'android' && setting === 'wifi') {
        await IntentLauncher.startActivityAsync(
          IntentLauncher.ActivityAction.WIFI_SETTINGS,
        );
        return;
      }
      if (Platform.OS !== 'web') {
        await Linking.openSettings();
        return;
      }
      appAlert(
        setting === 'gps' ? 'Cài đặt quyền vị trí trên trình duyệt' : 'Chức năng cần ứng dụng mobile',
        setting === 'gps'
          ? 'Trong Microsoft Edge, mở quyền của trang localhost:8081 từ biểu tượng bên trái thanh địa chỉ, đặt Vị trí thành Cho phép rồi tải lại trang.'
          : 'Wi-Fi và BLE cần ứng dụng mobile để kiểm tra hoặc thay đổi trạng thái.',
      );
    } catch (error) {
      console.error('Unable to open settings:', error);
      appAlert('Không mở được Cài đặt', 'Vui lòng mở Cài đặt thiết bị và bật chức năng tương ứng.');
    }
  };

  const openBluetoothSettings = async () => {
    try {
      if (Platform.OS === 'android') {
        await IntentLauncher.startActivityAsync('android.settings.BLUETOOTH_SETTINGS');
        return;
      }
      if (Platform.OS !== 'web') {
        await Linking.openSettings();
        return;
      }
      appAlert('Bluetooth chỉ dùng trên ứng dụng mobile', 'Mở ứng dụng GPS-Attendance trên điện thoại để quét BLE.');
    } catch (error) {
      console.error('Unable to open Bluetooth settings:', error);
      appAlert('Không mở được cài đặt Bluetooth', 'Vui lòng mở Cài đặt thiết bị và bật Bluetooth.');
    }
  };

  const openAppSettings = async () => {
    try {
      await Linking.openSettings();
    } catch (error) {
      console.error('Unable to open app settings:', error);
      appAlert('Không mở được Cài đặt ứng dụng', 'Hãy mở Cài đặt thiết bị và cấp quyền Thiết bị ở gần cho GPS-Attendance.');
    }
  };

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(PRIVACY_DISCLOSURE_STORAGE_KEY)
      .then((value) => {
        if (active) setPrivacyAccepted(value === 'accepted');
      })
      .catch(() => {
        if (active) setPrivacyAccepted(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const ensurePrivacyDisclosure = useCallback(
    (action: () => void | Promise<void>): boolean => {
      if (privacyAccepted === true) return true;
      pendingPermissionActionRef.current = action;
      setShowPrivacyDisclosure(true);
      return false;
    },
    [privacyAccepted],
  );

  const handleAcceptPrivacyDisclosure = useCallback(async () => {
    setShowPrivacyDisclosure(false);
    setPrivacyAccepted(true);
    try {
      await AsyncStorage.setItem(PRIVACY_DISCLOSURE_STORAGE_KEY, 'accepted');
    } catch (error) {
      console.warn('Unable to persist privacy disclosure acceptance:', error);
    }
    const nextAction = pendingPermissionActionRef.current;
    pendingPermissionActionRef.current = null;
    if (nextAction) {
      await nextAction();
    }
  }, []);

  const handleDeclinePrivacyDisclosure = useCallback(() => {
    setShowPrivacyDisclosure(false);
    pendingPermissionActionRef.current = null;
  }, []);

  const handleBleStatusAction = async () => {
    if (bleScanStatus === 'powered_off') {
      await openBluetoothSettings();
      return;
    }
    if (bleScanStatus === 'permission_denied') {
      if (!ensurePrivacyDisclosure(() => handleBleStatusAction())) return;
      try {
        const granted = await requestBluetoothPermissions();
        if (granted) {
          await refreshBleStatus();
          return;
        }
        await Linking.openSettings();
      } catch (error) {
        console.error('Unable to request Bluetooth permissions:', error);
        appAlert('Không thể cấp quyền Bluetooth', 'Mở Cài đặt ứng dụng và cho phép quyền Thiết bị ở gần.');
      }
      return;
    }
    await refreshBleStatus();
  };

  const promptToEnable = (setting: DeviceSetting, title: string, message: string) => {
    if (Platform.OS === 'web') {
      appAlert(
        title,
        setting === 'gps' || setting === 'app'
          ? `${message}\n\nTrong Microsoft Edge, mở quyền của trang localhost:8081 từ biểu tượng bên trái thanh địa chỉ, đặt Vị trí thành Cho phép rồi tải lại trang.`
          : message,
      );
      return;
    }
    if (Platform.OS === 'ios' && setting === 'wifi') {
      Alert.alert(title, `${message}\n\nMở Cài đặt > Wi‑Fi để bật kết nối.`, [
        { text: 'Đã hiểu', style: 'cancel' },
      ]);
      return;
    }
    Alert.alert(title, message, [
      { text: 'Để sau', style: 'cancel' },
      { text: 'Mở Cài đặt', onPress: () => void openDeviceSettings(setting) },
    ]);
  };

  const requestCurrentLocation = async (requestPermission: boolean) => {
    try {
      const servicesEnabled = await Location.hasServicesEnabledAsync();
      setGpsEnabled(servicesEnabled);
      if (!servicesEnabled) {
        promptToEnable(
          'gps',
          'GPS đang tắt',
          'Hãy bật Dịch vụ vị trí/GPS trên thiết bị rồi quay lại ứng dụng.',
        );
        return null;
      }

      let permission = await Location.getForegroundPermissionsAsync();
      if (!permission.granted && requestPermission) {
        if (!ensurePrivacyDisclosure(() => { void requestCurrentLocation(true); })) {
          return null;
        }
        permission = await Location.requestForegroundPermissionsAsync();
      }
      setLocationPermissionGranted(permission.granted);
      if (!permission.granted) {
        if (requestPermission) {
          promptToEnable(
            'app',
            'Cần quyền vị trí',
            'Hãy cho phép ứng dụng truy cập vị trí khi sử dụng để điểm danh GPS.',
          );
        }
        return null;
      }

      const current = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      setLocation(current);
      setGpsEnabled(true);
      setLocationPermissionGranted(true);
      return current;
    } catch (error) {
      console.error('Unable to read current location:', error);
      appAlert('Lỗi GPS', 'Không thể lấy vị trí hiện tại. Hãy kiểm tra GPS và quyền vị trí.');
      return null;
    }
  };

  const handleGpsPress = async () => {
    await requestCurrentLocation(true);
  };

  const handleWifiPress = async () => {
    if (Platform.OS === 'web') {
      appAlert(
        'Wi-Fi chỉ kiểm tra trên mobile',
        'Trang web vẫn dùng kết nối mạng hiện tại nhưng trình duyệt không cung cấp trạng thái Wi-Fi cho ứng dụng. Dùng app mobile để xem trạng thái Wi-Fi.',
      );
      return;
    }

    try {
      const network = await Network.getNetworkStateAsync();
      const connected =
        network.type === Network.NetworkStateType.WIFI && network.isConnected === true;
      setWifiConnected(connected);
      if (connected) {
        appAlert('Wi‑Fi đã kết nối', 'Thiết bị hiện đang sử dụng kết nối Wi‑Fi.');
      } else {
        promptToEnable(
          'wifi',
          'Wi‑Fi chưa kết nối',
          'Hãy bật Wi‑Fi và kết nối vào mạng. Trạng thái sẽ tự cập nhật khi quay lại ứng dụng.',
        );
      }
    } catch (error) {
      console.error('Unable to read Wi-Fi state:', error);
      setWifiConnected(null);
      promptToEnable(
        'wifi',
        'Không kiểm tra được Wi‑Fi',
        'Hãy kiểm tra Wi‑Fi trong Cài đặt thiết bị rồi quay lại ứng dụng.',
      );
    }
  };

  const handleDeviceSafetyPress = async () => {
    const security = await checkDeviceSecurity();
    setDeviceSecurity(security);
    if (!security.isRealDevice) {
      appAlert('Thiết bị chưa đạt kiểm tra', 'Ứng dụng đang chạy trên thiết bị mô phỏng / máy ảo. Hãy dùng thiết bị thật.');
      return;
    }
    if (location?.mocked) {
      appAlert('Phát hiện vị trí giả lập', 'Hãy tắt ứng dụng giả lập vị trí (Fake GPS) trước khi điểm danh.');
      return;
    }

    if (security.isRooted) {
      appAlert('Cảnh báo can thiệp hệ thống', 'Thiết bị đã bị Root / Jailbreak. Vui lòng sử dụng thiết bị nguyên bản để đảm bảo an toàn.');
      return;
    }

    appAlert(
      'Kiểm tra thiết bị hoàn tất',
      'Thiết bị vượt qua các kiểm tra cục bộ. Play Integrity sẽ được xác minh khi gửi yêu cầu điểm danh trên Android.',
    );
  };

  const handleCheckIn = async (qrToken = scannedQrToken ?? undefined) => {
    if (!session) return;
    const windowStatus = getSessionWindowStatus(session, serverNow);
    if (windowStatus !== 'open') {
      appAlert(
        windowStatus === 'pending' ? 'Phiên chưa mở' : 'Phiên đã kết thúc',
        windowStatus === 'pending'
          ? 'Buổi điểm danh chưa tới giờ mở. Bạn có thể quay lại khi phiên bắt đầu.'
          : 'Phiên điểm danh này không còn nhận điểm danh.',
      );
      return;
    }
    if (session.myAttendance.checkedInAt || session.myAttendance.status !== 'absent') {
      appAlert('Đã điểm danh', 'Bạn đã có trạng thái điểm danh cho phiên này.');
      return;
    }
    setIsCheckingIn(true);
    try {
      const [currentLocation, bleResult] = await Promise.all([
        requestCurrentLocation(true),
        session.bleVerificationMode === 'DISABLED'
          ? Promise.resolve(undefined)
          : refreshBleStatus(),
      ]);
      if (!currentLocation) return;

      const { latitude, longitude, accuracy } = currentLocation.coords;
      if (
        typeof latitude !== 'number' ||
        latitude < -90 ||
        latitude > 90 ||
        typeof longitude !== 'number' ||
        longitude < -180 ||
        longitude > 180
      ) {
        appAlert(
          'Lỗi tọa độ',
          'Tọa độ GPS không hợp lệ. Vui lòng kiểm tra lại thiết bị.',
        );
        return;
      }
      let currentAccuracy: number;
      try {
        currentAccuracy = sanitizeLocationAccuracy(accuracy);
      } catch (error) {
        if (!(error instanceof LocationAccuracyError)) throw error;
        appAlert(
          'Sai số GPS không hợp lệ',
          'Không xác định được sai số GPS hoặc sai số vượt quá 100 m. Hãy ra chỗ thoáng rồi thử lại.',
        );
        return;
      }

      if (!token) throw new Error('Phiên đăng nhập đã hết hạn');
      const payload = await buildCheckInPayload(
        session.id,
        {
          latitude,
          longitude,
          accuracy: currentAccuracy,
          timestamp: currentLocation.timestamp,
          isMockLocation: currentLocation.mocked ?? false,
        },
        token,
      );
      if (bleResult) payload.bleEvidence = bleResult.evidence;
      if (qrToken) payload.qrToken = qrToken;
      // Giữ ổn định Idempotency-Key qua cả retry tự động lẫn khi sinh viên bấm lại sau lỗi mạng tạm thời.
      if (pendingCheckInRef.current?.sessionId !== session.id) {
        pendingCheckInRef.current = {
          sessionId: session.id,
          key: `checkin-${session.id}-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`,
        };
      }
      const response = await AttendanceAPI.checkIn(
        payload,
        token,
        pendingCheckInRef.current.key,
      );

      if (!response.success) throw new Error(response.message || 'Điểm danh không thành công');
      pendingCheckInRef.current = null;
      setValidationResult(response.data);
      const checkedInAt = new Date(serverNow).toISOString();
      setCheckInTime(checkedInAt);
      setCheckInState(
        response.data.status === 'VALID'
          ? 'completed'
          : response.data.status === 'REVIEW'
            ? 'review'
            : 'failed',
      );
      setShowResultModal(true);
      if (response.data.status === 'VALID') {
        setSession((current) => current
          ? { ...current, myAttendance: { status: 'present', checkedInAt } }
          : current);
      }
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : 'Không thể thực hiện điểm danh.';
      const status = error instanceof ApiRequestError ? error.status : null;
      console.error('Check-in failed:', { message, httpStatus: status });
      setCheckInState('failed');
      appAlert(
        'Điểm danh thất bại',
        message,
      );
    } finally {
      setIsCheckingIn(false);
      setScannedQrToken(null);
    }
  };

  const openQrScanner = async () => {
    if (!cameraPermission?.granted) {
      if (!ensurePrivacyDisclosure(() => openQrScanner())) return;
      const permission = await requestCameraPermission();
      if (!permission.granted) {
        appAlert(
          'Cần quyền camera',
          Platform.OS === 'web'
            ? 'Cho phép camera cho trang localhost:8081 trong Microsoft Edge để quét mã QR.'
            : 'Cho phép camera để quét mã QR điểm danh.',
        );
        return;
      }
    }
    qrScanHandled.current = false;
    setIsQrScannerOpen(true);
  };

  const handleQrScanned = ({ data }: { data: string }) => {
    if (!data || data.length > 2048 || !isQrScannerOpen || qrScanHandled.current) return;
    qrScanHandled.current = true;
    setIsQrScannerOpen(false);
    setScannedQrToken(data);
    void handleCheckIn(data);
  };

  const distanceMeters = useMemo(() => {
    if (!session || !location) return null;
    return getDistanceInMeters(
      location.coords.latitude,
      location.coords.longitude,
      session.latitude,
      session.longitude,
    );
  }, [location, session]);

  const gpsStatus =
    gpsEnabled === null || locationPermissionGranted === null
      ? 'Đang kiểm tra'
      : !locationPermissionGranted
        ? 'Cần cấp quyền'
        : gpsEnabled
          ? 'Bật'
          : 'Tắt';
  const wifiStatus = wifiConnected === null
    ? Platform.OS === 'web'
      ? 'Chỉ trên ứng dụng mobile'
      : 'Đang kiểm tra'
    : wifiConnected
      ? 'Đã kết nối'
      : 'Chưa kết nối';
  const isDeviceSafe = deviceSecurity ? deviceSecurity.isSafe && !location?.mocked : false;
  const safetyStatus = !deviceSecurity
    ? 'Đang kiểm tra'
    : !deviceSecurity.isRealDevice
      ? 'Thiết bị ảo'
      : deviceSecurity.isRooted
        ? 'Đã Root'
        : location?.mocked
          ? 'Không an toàn'
          : 'An toàn';
  const safetyStatusColor = !deviceSecurity
    ? styles.warningValue
    : isDeviceSafe
      ? styles.goodValue
      : styles.badValue;
  const attendanceStatus = checkInState === 'completed'
    ? 'Thành công'
    : checkInState === 'review'
      ? 'Chờ xem xét'
      : checkInState === 'failed'
        ? 'Thử lại'
        : session?.myAttendance.status === 'present'
          ? 'Đã điểm danh'
          : session?.myAttendance.status === 'late'
            ? 'Đi muộn'
            : session?.myAttendance.status === 'excused'
              ? 'Có phép'
              : session?.status === 'open'
                ? 'Chưa điểm danh'
                : session?.status === 'pending'
                  ? 'Sắp mở'
                  : 'Đã kết thúc';

  const openMap = async () => {
    if (!session) return;
    router.push({
      pathname: '/attendance-location/[id]',
      params: { id: String(session.id) },
    });
  };

  if (isLoading) {
    return (
      <View style={[styles.centered, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.loadingText}>Đang tải chi tiết điểm danh...</Text>
      </View>
    );
  }

  if (!session) {
    return (
      <View style={[styles.centered, { paddingTop: insets.top }]}>
        <MaterialCommunityIcons name="alert-circle-outline" size={42} color="#C2413A" />
        <Text style={styles.errorTitle}>Không tải được chi tiết</Text>
        <Text style={styles.errorMessage}>{loadError ?? 'Không tìm thấy phiên điểm danh.'}</Text>
        <Button title="Quay lại" onPress={() => router.back()} style={styles.errorBackButton} />
      </View>
    );
  }

  const alreadyAttended = session.myAttendance.checkedInAt !== null ||
    session.myAttendance.status !== 'absent';
  const windowStatus = getSessionWindowStatus(session, serverNow);
  const checkInDisabled = isCheckingIn || windowStatus !== 'open' || alreadyAttended;
  const isWithinRange = distanceMeters !== null && distanceMeters <= session.radius;
  const statusColor = checkInState === 'failed' || windowStatus === 'closed' || windowStatus === 'cancelled'
    ? '#C2413A'
    : checkInState === 'review'
      ? '#A56A00'
      : alreadyAttended || checkInState === 'completed'
        ? '#176B45'
        : windowStatus === 'open'
          ? '#176B45'
          : '#A56A00';
  const bleDetectedSession =
    availableSessions.find(
      (candidate) =>
        toBleSessionShortId(candidate.id) === bleDetectedSessionShortId,
    ) ?? null;
  const bleStatusPresentation = getBleStatusPresentation(
    bleScanStatus,
    bleSignalRssi,
    bleDetectedFloor,
    session,
    bleDetectedSession,
  );
  const bleExpectedArea = formatSessionArea(session) ?? 'phòng học đã chọn';
  const bleDetectedArea =
    formatSessionArea(bleDetectedSession, bleDetectedFloor) ??
    (bleDetectedFloor === null ? null : `Tầng ${bleDetectedFloor}`);
  const bleStatusTone =
    bleStatusPresentation.tone === 'success'
        ? styles.bleStatusSuccess
        : bleStatusPresentation.tone === 'error'
          ? styles.bleStatusError
          : bleStatusPresentation.tone === 'warning'
            ? styles.bleStatusWarning
            : styles.bleStatusNeutral;

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: Math.max(insets.top, 12), paddingBottom: 18 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.navigationHeader}>
          <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={() => router.back()} style={styles.backButton}>
            <MaterialCommunityIcons name="arrow-left" size={22} color="#18382A" />
          </Pressable>
          <View style={styles.navigationTitleGroup}>
            <DluLogo size={28} />
            <Text style={styles.navigationTitle}>Chi tiết điểm danh</Text>
          </View>
          <View style={styles.backButtonPlaceholder} />
        </View>

        <Card style={styles.sessionCard}>
          <View style={styles.sessionCardTop}>
            <View style={styles.sessionIcon}>
              <MaterialCommunityIcons name="map-marker-check" size={22} color={COLORS.primary} />
            </View>
            <View style={styles.sessionHeading}>
              <Text style={styles.sessionTitle}>{session.title}</Text>
                <Text style={styles.sessionSubtitle}>
                  Phiên #{session.id} · {session.location?.room?.code ?? 'Chưa gán phòng'} · Bán kính {session.radius} m
                </Text>
            </View>
            <View style={[styles.statusBadge, windowStatus === 'open' ? styles.openBadge : styles.pendingBadge]}>
              <Text style={[styles.statusBadgeText, windowStatus === 'open' ? styles.openText : styles.pendingText]}>
                {windowStatus === 'open' ? 'Đang mở' : windowStatus === 'pending' ? 'Sắp mở' : 'Đã kết thúc'}
              </Text>
            </View>
          </View>
          <View style={styles.scheduleRow}>
            <MaterialCommunityIcons name="calendar-clock" size={15} color={COLORS.primary} />
            <Text style={styles.scheduleText}>
              {formatDate(session.openAt)} · {formatClock(session.openAt)} – {formatClock(session.closeAt)}
            </Text>
          </View>
        </Card>

        <Text style={styles.sectionTitle}>Thông tin điểm danh</Text>
        <Card style={styles.detailsCard}>
          <InfoRow
            icon="domain"
            label="Phòng / tòa"
            value={[
              session.location?.room?.code,
              session.location?.building?.code,
            ].filter(Boolean).join(' · ') || 'Địa điểm chưa liên kết'}
          />
          <InfoRow
            icon="crosshairs-gps"
            label="Tâm GPS cố định"
            value={`${session.latitude.toFixed(6)}, ${session.longitude.toFixed(6)}`}
          />
          <InfoRow
            icon="clock-outline"
            label="Thời gian điểm danh"
            value={formatTime(checkInTime ?? session.myAttendance.checkedInAt)}
          />
          <InfoRow
            icon="autorenew"
            label="Hình thức"
            value={Platform.OS === 'web' ? 'GPS + QR trên web' : 'GPS + BLE/QR trên mobile'}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Mở bản đồ và kiểm tra vị trí điểm danh"
            onPress={() => void openMap()}
            style={{ width: '100%' }}
          >
            <InfoRow
              icon="map-marker-outline"
              label="Vị trí"
              value={location ? isWithinRange ? 'Trong phạm vi cho phép' : 'Ngoài phạm vi cho phép' : 'Chưa xác định'}
              valueColor={location ? isWithinRange ? '#176B45' : '#C2413A' : undefined}
            />
          </Pressable>
          <InfoRow
            icon="map-marker-distance"
            label="Khoảng cách"
            value={distanceMeters === null ? 'Chưa xác định' : `${distanceMeters} m / bán kính ${session.radius} m`}
          />
          <InfoRow
            icon="target"
            label="GPS Accuracy thiết bị"
            value={
              location?.coords.accuracy == null
                ? 'Chưa xác định'
                : `±${Math.round(location.coords.accuracy)} m`
            }
          />
          <Pressable accessibilityRole="button" onPress={() => void handleGpsPress()} style={styles.infoRow}>
            <View style={styles.infoLabelGroup}>
              <MaterialCommunityIcons name="crosshairs-gps" size={16} color="#5D7063" />
              <Text style={styles.infoLabel}>GPS</Text>
            </View>
            <Text style={[styles.infoValue, gpsEnabled && locationPermissionGranted ? styles.goodValue : styles.warningValue]}>{gpsStatus}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => void handleWifiPress()} style={styles.infoRow}>
            <View style={styles.infoLabelGroup}>
              <MaterialCommunityIcons name="wifi" size={16} color="#5D7063" />
              <Text style={styles.infoLabel}>Wi‑Fi</Text>
            </View>
            <Text style={[styles.infoValue, wifiConnected ? styles.goodValue : styles.warningValue]}>{wifiStatus}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={handleDeviceSafetyPress} style={styles.infoRow}>
            <View style={styles.infoLabelGroup}>
              <MaterialCommunityIcons name="shield-check-outline" size={16} color="#5D7063" />
              <Text style={styles.infoLabel}>Thiết bị</Text>
            </View>
            <Text style={[styles.infoValue, safetyStatusColor]} numberOfLines={1}>
              {Device.modelName ?? 'Thiết bị'} · {safetyStatus}
            </Text>
          </Pressable>
          <InfoRow icon="check-circle-outline" label="Trạng thái" value={attendanceStatus} valueColor={statusColor} />
        </Card>

        <Text style={styles.hintText}>
          GPS xác minh vị trí của thiết bị trong khu vực học tập, không chứng minh danh tính người đang cầm thiết bị. Chạm GPS hoặc Wi‑Fi nếu cần mở cài đặt.
        </Text>
      </ScrollView>

      <View style={[styles.bottomActions, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <Pressable accessibilityRole="button" onPress={() => void openMap()} style={styles.mapButton}>
          <MaterialCommunityIcons name="map-marker-radius-outline" size={18} color={COLORS.primary} />
          <Text style={styles.mapButtonText}>Xem vị trí điểm danh</Text>
        </Pressable>
        {Platform.OS !== 'web' && session.bleVerificationMode !== 'DISABLED' && (
          <View
            accessibilityLiveRegion="polite"
            style={[styles.bleStatusCard, bleStatusTone]}
          >
            {bleScanStatus === 'scanning' ? (
              <ActivityIndicator size="small" color="#9A6800" />
            ) : (
              <MaterialCommunityIcons
                name={bleStatusPresentation.icon}
                size={20}
                color={
                  bleStatusPresentation.tone === 'success'
                    ? '#176B45'
                    : bleStatusPresentation.tone === 'error'
                      ? '#C2413A'
                      : '#9A6800'
                }
              />
            )}
            <View style={styles.bleStatusTextGroup}>
              <Text style={styles.bleStatusMessage}>
                {bleStatusPresentation.message}
              </Text>
              {bleStatusPresentation.detail && (
                <Text style={styles.bleStatusDetail}>
                  {bleStatusPresentation.detail}
                </Text>
              )}
            </View>
            {bleStatusPresentation.action && (
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleBleStatusAction()}
                disabled={bleScanStatus === 'scanning'}
                style={styles.bleStatusAction}
              >
                <Text style={styles.bleStatusActionText}>
                  {bleStatusPresentation.action}
                </Text>
              </Pressable>
            )}
          </View>
        )}
        <Pressable
          accessibilityRole="button"
          onPress={() => void openQrScanner()}
          disabled={checkInDisabled}
          style={[styles.qrButton, checkInDisabled && styles.qrButtonDisabled]}
        >
          <MaterialCommunityIcons name="qrcode-scan" size={18} color={COLORS.primary} />
          <Text style={styles.qrButtonText}>
            {scannedQrToken ? 'Quét lại mã QR lớp học' : 'Quét mã QR lớp học'}
          </Text>
        </Pressable>
        <TouchableOpacity
          accessibilityRole="button"
          activeOpacity={0.85}
          onPress={() => void handleCheckIn()}
          disabled={checkInDisabled}
          style={[styles.checkInButton, checkInDisabled && styles.checkInButtonDisabled]}
        >
          {isCheckingIn ? <ActivityIndicator color="#FFFFFF" /> : <MaterialCommunityIcons name="check" size={20} color="#FFFFFF" />}
          <Text style={styles.checkInButtonText}>
            {isCheckingIn
              ? 'Đang điểm danh...'
              : alreadyAttended
                ? 'Đã điểm danh'
                : windowStatus === 'pending'
                  ? 'Chưa đến giờ điểm danh'
                  : windowStatus !== 'open'
                    ? 'Phiên đã kết thúc'
                    : 'Điểm danh'}
          </Text>
        </TouchableOpacity>
      </View>

      <AttendanceModal
        visible={showResultModal}
        result={validationResult}
        onClose={() => setShowResultModal(false)}
        bleScanStatus={bleScanStatus}
        onOpenBluetoothSettings={() => void openBluetoothSettings()}
        onOpenAppSettings={() => void openAppSettings()}
        onRetryBleScan={() => void refreshBleStatus()}
        bleDetectedFloor={bleDetectedFloor}
        bleExpectedArea={bleExpectedArea}
        bleDetectedArea={bleDetectedArea}
      />
      <PrivacyDisclosureModal
        visible={showPrivacyDisclosure}
        onAccept={() => void handleAcceptPrivacyDisclosure()}
        onDecline={handleDeclinePrivacyDisclosure}
      />
      <Modal
        visible={isQrScannerOpen}
        animationType="slide"
        onRequestClose={() => setIsQrScannerOpen(false)}
      >
        <View style={styles.qrScanner}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={handleQrScanned}
          />
          <View style={[styles.qrScannerHeader, { paddingTop: Math.max(insets.top, 16) }]}>
            <Text style={styles.qrScannerTitle}>Quét mã QR điểm danh</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setIsQrScannerOpen(false)}
              style={styles.qrScannerClose}
            >
              <MaterialCommunityIcons name="close" size={22} color="#FFFFFF" />
            </Pressable>
          </View>
          <View style={styles.qrScannerTarget} />
          <Text style={[styles.qrScannerHint, { marginBottom: Math.max(insets.bottom, 20) }]}>
            Đưa mã QR đang hiển thị trên màn hình giảng viên vào khung
          </Text>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F6FAF7' },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24, backgroundColor: '#F6FAF7' },
  loadingText: { marginTop: 12, color: '#5D7063', fontSize: 14 },
  errorTitle: { marginTop: 12, color: '#18382A', fontSize: 17, fontWeight: '700', textAlign: 'center' },
  errorMessage: { marginTop: 6, color: '#707A73', fontSize: 13, lineHeight: 19, textAlign: 'center' },
  errorBackButton: { marginTop: 18, minWidth: 140 },
  content: { paddingHorizontal: 16, gap: 14 },
  navigationHeader: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backButton: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  backButtonPlaceholder: { width: 38, height: 38 },
  navigationTitle: { color: '#18382A', fontSize: 16, fontWeight: '700' },
  navigationTitleGroup: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  sessionCard: { padding: 14, borderRadius: 17, backgroundColor: '#FFFFFF' },
  sessionCardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sessionIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: '#E9F4ED', alignItems: 'center', justifyContent: 'center' },
  sessionHeading: { flex: 1 },
  sessionTitle: { color: '#18382A', fontSize: 15, fontWeight: '800' },
  sessionSubtitle: { marginTop: 4, color: '#7C8D81', fontSize: 11 },
  statusBadge: { borderRadius: 16, paddingHorizontal: 9, paddingVertical: 5 },
  openBadge: { backgroundColor: '#E9F4ED' },
  pendingBadge: { backgroundColor: '#FFF2D9' },
  statusBadgeText: { fontSize: 10, fontWeight: '700' },
  openText: { color: '#176B45' },
  pendingText: { color: '#9A6800' },
  scheduleRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 13 },
  scheduleText: { color: '#626C66', fontSize: 11, fontWeight: '600' },
  sectionTitle: { marginTop: 2, marginBottom: -6, color: '#18382A', fontSize: 14, fontWeight: '800' },
  detailsCard: { paddingVertical: 4, paddingHorizontal: 12, borderRadius: 16, backgroundColor: '#FFFFFF' },
  infoRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#DDE9E0' },
  infoLabelGroup: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
  infoLabel: { color: '#5D7063', fontSize: 11 },
  infoValue: { flex: 1, color: '#18382A', fontSize: 11, fontWeight: '600', textAlign: 'right' },
  goodValue: { color: '#176B45' },
  warningValue: { color: '#A56A00' },
  badValue: { color: '#C2413A' },
  hintText: { marginHorizontal: 5, color: '#5D7063', fontSize: 11, lineHeight: 16, textAlign: 'center' },
  bottomActions: { gap: 9, paddingHorizontal: 16, paddingTop: 10, backgroundColor: '#F6FAF7', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#DDE9E0' },
  bleStatusCard: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 11, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  bleStatusSuccess: { backgroundColor: '#E9F4ED', borderColor: '#A9D6BE' },
  bleStatusWarning: { backgroundColor: '#FFF6E5', borderColor: '#E8C77F' },
  bleStatusError: { backgroundColor: '#FFF0EE', borderColor: '#E8B4AF' },
  bleStatusNeutral: { backgroundColor: '#F0F4F1', borderColor: '#DDE9E0' },
  bleStatusTextGroup: { flex: 1, gap: 2 },
  bleStatusMessage: { color: '#18382A', fontSize: 11, fontWeight: '700' },
  bleStatusDetail: { color: '#5D7063', fontSize: 10, lineHeight: 14 },
  bleStatusAction: { paddingHorizontal: 6, paddingVertical: 8 },
  bleStatusActionText: { color: COLORS.primary, fontSize: 11, fontWeight: '800' },
  mapButton: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: '#A9D6BE', borderRadius: 10, backgroundColor: '#FFFFFF' },
  mapButtonText: { color: COLORS.primary, fontSize: 13, fontWeight: '700' },
  qrButton: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: '#A9D6BE', borderRadius: 10, backgroundColor: '#FFFFFF' },
  qrButtonDisabled: { opacity: 0.55 },
  qrButtonText: { color: COLORS.primary, fontSize: 13, fontWeight: '700' },
  qrScanner: { flex: 1, alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#000000' },
  qrScannerHeader: { width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  qrScannerTitle: { flex: 1, color: '#FFFFFF', fontSize: 17, fontWeight: '700', textAlign: 'center' },
  qrScannerClose: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  qrScannerTarget: { width: 250, height: 250, borderWidth: 3, borderColor: '#FFFFFF', borderRadius: 22 },
  qrScannerHint: { marginHorizontal: 30, color: '#FFFFFF', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  checkInButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 11, backgroundColor: COLORS.primary },
  checkInButtonDisabled: { backgroundColor: '#AAB8B0' },
  checkInButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
});
