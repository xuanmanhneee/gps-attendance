import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  Easing,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/components/ui/app-text';
import { TextInput } from '@/components/ui/app-text-input';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Svg, { Circle } from 'react-native-svg';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Application from 'expo-application';
import * as Device from 'expo-device';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Location from 'expo-location';
import * as Network from 'expo-network';
import * as Clipboard from 'expo-clipboard';
import type {
  DeviceBindingRequestResponse,
  UserProfileResponse,
} from '@gps-attendance/shared';

import { AttendanceAPI, type MyDevice } from '../../api/attendance.api';
import { DluLogo } from '../../components/dlu-logo';
import { DluWatermarkBackground } from '../../components/dlu-watermark-background';
import { ConfirmDialog } from '../../components/confirm-dialog';
import {
  AnimatedEntrance,
  AnimatedScalePressable,
} from '../../components/ui/animated-effects';
import { COLORS, Fonts } from '../../constants/theme';
import { useAuth } from '../../context/auth-context';
import { userApi } from '../../api/user.api';
import { checkDeviceSecurity } from '../../services/integrity';
import { withExponentialBackoff } from '../../services/retry';
import { getDeviceId } from '../../services/device-id';
import {
  getBluetoothState,
  requestBluetoothPermissions,
  subscribeBluetoothState,
  type BluetoothState,
} from '../../services/ble-attendance';
import { appAlert } from '../../utils/app-alert';
import { semesterForDate, type SemesterInfo } from '../../utils/semester';

type SemesterAttendanceStats = {
  totalSessions: number;
  presentCount: number;
  lateCount: number;
  absentCount: number;
  excusedCount: number;
};

type PermissionState = 'granted' | 'denied' | 'disabled' | 'unknown';
type SettingsTarget = 'gps' | 'wifi' | 'bluetooth' | 'app';
type MyDeviceState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'loaded'; device: MyDevice | null; currentDeviceId: string };

function StatusRow({
  icon,
  label,
  value,
  statusColor,
  onPress,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  label: string;
  value: string;
  statusColor: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}. Chạm để xem hoặc thay đổi cài đặt.`}
      onPress={onPress}
      style={({ pressed }) => [styles.statusRow, pressed && styles.rowPressed]}
    >
      <MaterialCommunityIcons name={icon} size={17} color={statusColor} />
      <Text style={styles.statusLabel}>{label}</Text>
      <View
        style={[
          styles.statusBadge,
          {
            backgroundColor:
              statusColor === '#C2413A'
                ? '#FDEAE8'
                : statusColor === '#A56A00'
                  ? '#FFF4DB'
                  : '#E9F4ED',
          },
        ]}
      >
        <Text style={[styles.statusValue, { color: statusColor }]}>{value}</Text>
      </View>
      {label === 'Bluetooth / BLE' || label === 'Bluetooth' ? (
        <MaterialCommunityIcons name="chevron-right" size={17} color="#7C8D81" />
      ) : null}
    </Pressable>
  );
}

function DeviceRow({
  icon,
  label,
  value,
  monospace = false,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  label: string;
  value: string;
  monospace?: boolean;
}) {
  return (
    <View style={styles.deviceRow}>
      <View style={styles.deviceRowLabel}>
        <MaterialCommunityIcons name={icon} size={15} color="#5D7063" />
        <Text style={styles.deviceLabel}>{label}</Text>
      </View>
      <Text
        style={[
          styles.deviceValue,
          monospace && styles.monoValue,
          label === 'Phiên bản app' && styles.appVersionValue,
        ]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

function Badge({
  label,
  color,
  background,
}: {
  label: string;
  color: string;
  background: string;
}) {
  return (
    <View style={[styles.badge, { backgroundColor: background }]}>
      <Text style={[styles.badgeText, { color }]}>{label}</Text>
    </View>
  );
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

function StatisticCard({
  label,
  value,
  color,
  progress,
  onPress,
}: {
  label: string;
  value: string | number;
  color: string;
  progress: number;
  onPress?: () => void;
}) {
  const size = 62;
  const strokeWidth = 6;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clampedProgress = Math.max(0, Math.min(100, progress));
  const animatedProgress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.timing(animatedProgress, {
      toValue: clampedProgress,
      duration: 720,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [animatedProgress, clampedProgress]);

  const strokeDashoffset = animatedProgress.interpolate({
    inputRange: [0, 100],
    outputRange: [circumference, 0],
  });

  const content = (
    <>
      <View style={styles.statisticRing}>
        <Svg width={size} height={size}>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke="#E5ECE7"
            strokeWidth={strokeWidth}
            fill="none"
          />
          <AnimatedCircle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={color}
            strokeWidth={strokeWidth}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={strokeDashoffset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </Svg>
        <Text style={[styles.statisticValue, styles.statisticValueInRing, { color }]}>
          {value}
        </Text>
      </View>
      <Text style={[styles.statisticLabel, { color }]} numberOfLines={2}>
        {label}
      </Text>
    </>
  );

  if (!onPress) {
    return <View style={styles.statisticCard}>{content}</View>;
  }

  return (
    <AnimatedScalePressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}. Nhấn để xem lịch sử tương ứng`}
      containerStyle={{ flex: 1 }}
      onPress={onPress}
      scaleTo={0.95}
      style={[styles.statisticCard, { flex: 0 }]}
    >
      {content}
    </AnimatedScalePressable>
  );
}

function truncateDeviceId(deviceId: string): string {
  if (deviceId.length <= 18) return deviceId;
  return `${deviceId.slice(0, 11)}…${deviceId.slice(-4)}`;
}

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, token, logout, isLoading: isAuthLoading } = useAuth();
  const [profile, setProfile] = useState<UserProfileResponse | null>(null);
  const [currentSemester, setCurrentSemester] = useState<SemesterInfo>(() =>
    semesterForDate(),
  );
  const [attendanceSummary, setAttendanceSummary] =
    useState<SemesterAttendanceStats | null>(null);
  const [myDeviceState, setMyDeviceState] = useState<MyDeviceState>({
    status: 'loading',
  });
  const [deviceBindingRequest, setDeviceBindingRequest] =
    useState<DeviceBindingRequestResponse | null>(null);
  const [showBindingRequestModal, setShowBindingRequestModal] = useState(false);
  const [bindingRequestReason, setBindingRequestReason] = useState('');
  const [isSubmittingBindingRequest, setIsSubmittingBindingRequest] =
    useState(false);
  const [gpsState, setGpsState] = useState<PermissionState>('unknown');
  const [bluetoothState, setBluetoothState] =
    useState<BluetoothState>('Unknown');
  const [wifiConnected, setWifiConnected] = useState<boolean | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [hasMockLocation, setHasMockLocation] = useState<boolean | null>(null);
  const [deviceSecurity, setDeviceSecurity] = useState<Awaited<ReturnType<typeof checkDeviceSecurity>> | null>(null);

  const refreshDeviceStatus = useCallback(async () => {
    try {
      const [permission, locationEnabled, security] = await Promise.all([
        Location.getForegroundPermissionsAsync(),
        Location.hasServicesEnabledAsync(),
        checkDeviceSecurity(),
      ]);
      setGpsState(!permission.granted ? 'denied' : locationEnabled ? 'granted' : 'disabled');
      setDeviceSecurity(security);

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

      if (permission.granted && locationEnabled) {
        try {
          const location = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          });
          setHasMockLocation(location.mocked ?? false);
        } catch {
          setHasMockLocation(null);
        }
      } else {
        setHasMockLocation(null);
      }
    } catch (error) {
      console.warn('Unable to read device permission state:', error);
      setGpsState('unknown');
      setWifiConnected(null);
      setHasMockLocation(null);
    }
  }, []);

  const refreshBluetoothStatus = useCallback(async () => {
    try {
      setBluetoothState(await getBluetoothState());
    } catch (error) {
      console.warn('Unable to read Bluetooth state:', error);
      setBluetoothState('Unknown');
    }
  }, []);

  const loadProfile = useCallback(async () => {
    try {
      setProfile(await withExponentialBackoff(() => userApi.getProfile()));
    } catch (error) {
      console.warn('Unable to load profile:', error);
      setProfile(null);
    }
  }, []);

  const loadAttendanceSummary = useCallback(
    async (semester: SemesterInfo) => {
      if (!token) {
        setAttendanceSummary(null);
        return;
      }
      try {
        // Lọc theo học kỳ hiện tại (giờ VN) để khi sang kỳ mới số liệu và nhãn tự động đổi cùng nhau.
        const response = await AttendanceAPI.getAttendanceHistory(token);
        if (!response.success) return;
        const records = Array.isArray(response.data) ? response.data : [];
        const semesterRecords = records.filter(
          (item) => semesterForDate(item.openAt).key === semester.key,
        );
        const activeRecords = semesterRecords.filter(
          (item) => item.sessionStatus !== 'cancelled',
        );
        setAttendanceSummary({
          totalSessions: activeRecords.length,
          presentCount: activeRecords.filter((item) => item.status === 'present')
            .length,
          lateCount: activeRecords.filter((item) => item.status === 'late').length,
          absentCount: semesterRecords.filter(
            (item) => item.status === 'absent' && item.sessionStatus === 'closed',
          ).length,
          excusedCount: activeRecords.filter((item) => item.status === 'excused')
            .length,
        });
      } catch (error) {
        console.warn('Unable to load attendance summary:', error);
      }
    },
    [token],
  );

  const loadMyDevice = useCallback(async () => {
    if (!token) {
      setMyDeviceState({ status: 'error' });
      return;
    }
    setMyDeviceState({ status: 'loading' });
    try {
      const [deviceResponse, requestResponse, currentDeviceId] = await Promise.all([
        AttendanceAPI.getMyDevice(token),
        AttendanceAPI.getMyDeviceBindingRequest(token),
        getDeviceId(),
      ]);
      if (!deviceResponse.success || !requestResponse.success) {
        setMyDeviceState({ status: 'error' });
        return;
      }
      setMyDeviceState({
        status: 'loaded',
        device: deviceResponse.data,
        currentDeviceId,
      });
      setDeviceBindingRequest(requestResponse.data);
    } catch (error) {
      console.warn('Unable to load account-bound device:', error);
      setMyDeviceState({ status: 'error' });
    }
  }, [token]);

  const submitDeviceBindingRequest = async () => {
    const reason = bindingRequestReason.trim();
    if (reason.length < 3) {
      appAlert('Thiếu lý do', 'Vui lòng nhập lý do dài ít nhất 3 ký tự.');
      return;
    }
    if (!token) return;

    try {
      setIsSubmittingBindingRequest(true);
      const response = await AttendanceAPI.submitDeviceBindingRequest(
        {
          deviceId: await getDeviceId(),
          platform:
            Platform.OS === 'ios'
              ? 'ios'
              : Platform.OS === 'android'
                ? 'android'
                : 'web',
          model: Device.modelName ?? undefined,
          reason,
        },
        token,
      );
      if (!response.success) {
        appAlert('Không gửi được yêu cầu', response.message);
        return;
      }
      setDeviceBindingRequest(response.data);
      setBindingRequestReason('');
      setShowBindingRequestModal(false);
      appAlert(
        'Đã gửi yêu cầu',
        'Yêu cầu đang chờ Giảng viên phụ trách lớp duyệt nếu lớp được Admin ủy quyền; nếu không, Admin sẽ duyệt. Thiết bị mới chưa được tin cậy tự động.',
      );
    } catch (error) {
      console.error('Unable to submit device binding request:', error);
      appAlert('Không gửi được yêu cầu', 'Vui lòng thử lại sau.');
    } finally {
      setIsSubmittingBindingRequest(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      const semester = semesterForDate();
      setCurrentSemester(semester);
      void loadAttendanceSummary(semester);
    }, [loadAttendanceSummary]),
  );

  useEffect(() => {
    void loadProfile();
    void loadMyDevice();
    void refreshDeviceStatus();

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
        void refreshDeviceStatus();
        void loadMyDevice();
      }
    });

    return () => {
      networkSubscription?.remove();
      appStateSubscription.remove();
    };
  }, [loadMyDevice, loadProfile, refreshDeviceStatus]);

  useEffect(() => {
    void refreshBluetoothStatus();
    const bluetoothSubscription =
      subscribeBluetoothState(setBluetoothState);
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshBluetoothStatus();
    });
    return () => {
      bluetoothSubscription?.remove();
      appStateSubscription.remove();
    };
  }, [refreshBluetoothStatus]);

  const openSettings = async (target: SettingsTarget) => {
    try {
      if (Platform.OS === 'web') {
        appAlert(
          target === 'gps' || target === 'app'
            ? 'Cài đặt quyền vị trí trên trình duyệt'
            : 'Cài đặt thiết bị',
          target === 'gps' || target === 'app'
            ? 'Trong Microsoft Edge, mở quyền của trang localhost:8081 từ biểu tượng bên trái thanh địa chỉ, đặt Vị trí thành Cho phép rồi tải lại trang.'
            : 'Wi-Fi và Bluetooth chỉ được quản lý trực tiếp trong cài đặt thiết bị hoặc ứng dụng mobile.',
        );
        return;
      }

      if (target === 'app') {
        await Linking.openSettings();
        return;
      }

      if (Platform.OS === 'android') {
        const action = target === 'gps'
          ? IntentLauncher.ActivityAction.LOCATION_SOURCE_SETTINGS
          : target === 'wifi'
            ? IntentLauncher.ActivityAction.WIFI_SETTINGS
            : IntentLauncher.ActivityAction.BLUETOOTH_SETTINGS;
        await IntentLauncher.startActivityAsync(action);
        return;
      }

      appAlert(
        'Cần thay đổi cài đặt',
        target === 'gps'
          ? 'Mở Cài đặt > Quyền riêng tư & bảo mật > Dịch vụ định vị để bật vị trí.'
          : target === 'wifi'
            ? 'Mở Cài đặt > Wi‑Fi để bật hoặc kết nối mạng.'
            : 'Mở Cài đặt > Bluetooth để kiểm tra hoặc bật Bluetooth.',
      );
    } catch (error) {
      console.error('Unable to open device settings:', error);
      appAlert('Không mở được Cài đặt', 'Vui lòng mở Cài đặt thiết bị và thay đổi trạng thái tương ứng.');
    }
  };

  const handleGpsPress = async () => {
    if (gpsState === 'granted') {
      appAlert('GPS đã sẵn sàng', 'Ứng dụng đã được cấp quyền và dịch vụ vị trí đang bật.');
      return;
    }

    try {
      if (gpsState === 'denied') {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted) {
          if (Platform.OS === 'web') {
            appAlert(
              'Cần quyền vị trí',
              'Trong Microsoft Edge, mở quyền của trang localhost:8081 từ biểu tượng bên trái thanh địa chỉ, đặt Vị trí thành Cho phép rồi tải lại trang.',
            );
            return;
          }
          Alert.alert('Cần quyền vị trí', 'Cho phép ứng dụng truy cập vị trí trong khi sử dụng.', [
            { text: 'Để sau', style: 'cancel' },
            { text: 'Mở cài đặt', onPress: () => void openSettings('app') },
          ]);
          return;
        }
      }

      const enabled = await Location.hasServicesEnabledAsync();
      if (!enabled) {
        if (Platform.OS === 'web') {
          appAlert(
            'Vị trí không khả dụng',
            'Hãy bật dịch vụ vị trí của thiết bị và cho phép trang localhost:8081 truy cập vị trí trong cài đặt Microsoft Edge.',
          );
          return;
        }
        Alert.alert('GPS đang tắt', 'Bật Dịch vụ vị trí để dùng điểm danh GPS.', [
          { text: 'Để sau', style: 'cancel' },
          { text: 'Mở cài đặt', onPress: () => void openSettings('gps') },
        ]);
        return;
      }
      await refreshDeviceStatus();
    } catch (error) {
      console.error('Unable to request location permission:', error);
      await openSettings('app');
    }
  };

  const handleWifiPress = async () => {
    if (Platform.OS === 'web') {
      appAlert(
        'Wi-Fi chỉ kiểm tra trên mobile',
        'Trang web vẫn dùng kết nối mạng hiện tại nhưng trình duyệt không cung cấp trạng thái Wi-Fi cho ứng dụng. Dùng app mobile để xem trạng thái Wi-Fi.',
      );
      return;
    }

    if (wifiConnected) {
      appAlert('Wi‑Fi đã kết nối', 'Thiết bị đang sử dụng mạng Wi‑Fi.');
      return;
    }
    if (Platform.OS === 'ios') {
      appAlert('Wi‑Fi chưa kết nối', 'Mở Cài đặt > Wi‑Fi để bật hoặc chọn mạng.');
      return;
    }
    Alert.alert('Wi‑Fi chưa kết nối', 'Bật Wi‑Fi hoặc chọn một mạng khả dụng.', [
      { text: 'Để sau', style: 'cancel' },
      { text: 'Mở cài đặt', onPress: () => void openSettings('wifi') },
    ]);
  };

  const handleBluetoothPress = async () => {
    if (Platform.OS === 'web') {
      appAlert(
        'BLE cần ứng dụng mobile',
        'Quét và phát tín hiệu BLE điểm danh cần native module trong bản app Android/iOS. Trên web, hãy dùng GPS/QR; cài app mobile để sử dụng BLE.',
      );
      return;
    }

    let currentState: BluetoothState;
    try {
      currentState = await getBluetoothState();
    } catch (error) {
      console.error('Unable to check Bluetooth state:', error);
      appAlert('Không đọc được Bluetooth', 'Hãy kiểm tra trạng thái trong cài đặt thiết bị.');
      return;
    }
    setBluetoothState(currentState);
    if (currentState === 'NativeModuleUnavailable') {
      appAlert(
        'Cần cài bản app hỗ trợ BLE',
        'Bản app hiện tại chưa chứa native BLE module (ví dụ Expo Go hoặc APK cũ). Hãy cài lại bản Android được build sau khi thêm BLE. Điểm danh GPS/QR vẫn dùng được.',
      );
      return;
    }
    if (currentState === 'PoweredOn') {
      appAlert('Bluetooth đã bật', 'Thiết bị sẵn sàng quét hoặc phát tín hiệu BLE.');
      return;
    }
    if (currentState === 'Unauthorized') {
      const granted = await requestBluetoothPermissions();
      if (granted) {
        try {
          currentState = await getBluetoothState();
          setBluetoothState(currentState);
          if (currentState === 'PoweredOn') return;
        } catch (error) {
          console.error('Unable to refresh Bluetooth state:', error);
        }
      }
    }
    Alert.alert(
      'Bluetooth chưa sẵn sàng',
      currentState === 'Unsupported'
        ? 'Thiết bị này không có bộ điều hợp BLE. Điểm danh GPS/QR vẫn có thể tiếp tục theo cấu hình phiên.'
        : currentState === 'Unauthorized'
          ? 'Cần cấp quyền Bluetooth trong cài đặt hệ điều hành.'
          : 'Bật Bluetooth để quét hoặc phát tín hiệu BLE.',
      [
        { text: 'Đóng', style: 'cancel' },
        { text: 'Mở cài đặt', onPress: () => void openSettings('bluetooth') },
      ],
    );
  };

  const handleSafetyPress = async () => {
    const security = await checkDeviceSecurity();
    setDeviceSecurity(security);
    if (!security.isRealDevice) {
      appAlert('Thiết bị mô phỏng', 'Ứng dụng đang chạy trên simulator/emulator, chưa thể xác minh an toàn thiết bị.');
    } else if (hasMockLocation) {
      appAlert('Vị trí giả lập', 'Thiết bị đang báo vị trí giả lập. Hãy tắt ứng dụng giả vị trí trước khi điểm danh.');
    } else if (security.isRooted) {
      appAlert('Cảnh báo can thiệp hệ thống', 'Thiết bị đã bị Root / Jailbreak. Vui lòng sử dụng thiết bị nguyên bản để đảm bảo an toàn.');
    } else {
      appAlert(
        'Thiết bị an toàn',
        'Đã xác thực tính toàn vẹn: Thiết bị phần cứng thật, nguyên bản (chưa Root/Jailbreak), định vị GPS chuẩn xác.',
      );
    }
  };

  const handleLogout = () => setShowLogoutConfirm(true);

  const confirmLogout = async () => {
    try {
      setIsLoggingOut(true);
      await logout();
      setShowLogoutConfirm(false);
      router.replace('/login');
    } catch {
      appAlert('Lỗi', 'Không thể đăng xuất. Vui lòng thử lại.');
    } finally {
      setIsLoggingOut(false);
    }
  };

  const profileName = profile?.fullname ?? user?.name ?? 'Sinh viên';
  const profileCode = profile?.code ?? user?.code ?? 'Chưa cập nhật';
  const roleLabel = (profile?.role ?? user?.role) === 'participant'
    ? 'Sinh viên'
    : (profile?.role ?? user?.role) === 'organizer'
      ? 'Giảng viên'
      : 'Quản trị viên';
  const gpsLabel = gpsState === 'granted'
    ? 'Đã cấp'
    : gpsState === 'disabled'
      ? 'GPS đang tắt'
      : gpsState === 'denied'
        ? 'Chưa cấp'
        : 'Đang kiểm tra';
  const wifiLabel = wifiConnected === null
    ? Platform.OS === 'web'
      ? 'Chỉ trên ứng dụng mobile'
      : 'Đang kiểm tra'
    : wifiConnected
      ? 'Đã kết nối'
      : 'Chưa kết nối';
  const bluetoothLabel =
    Platform.OS === 'web'
      ? 'Chỉ trên ứng dụng mobile'
      : bluetoothState === 'PoweredOn'
      ? 'Đã bật'
      : bluetoothState === 'PoweredOff'
        ? 'Đang tắt'
        : bluetoothState === 'Unauthorized'
          ? 'Chưa cấp quyền'
          : bluetoothState === 'Unsupported'
            ? 'Không hỗ trợ'
            : bluetoothState === 'NativeModuleUnavailable'
              ? 'Cần cài bản hỗ trợ BLE'
            : 'Đang kiểm tra';
  const green = '#176B45';
  const amber = '#A56A00';
  const red = '#C2413A';
  const isDeviceSafe = deviceSecurity ? deviceSecurity.isSafe && !hasMockLocation : false;
  const deviceSafetyLabel = !deviceSecurity
    ? 'Đang kiểm tra'
    : !deviceSecurity.isRealDevice
      ? 'Thiết bị ảo'
      : deviceSecurity.isRooted
        ? 'Đã Root'
        : hasMockLocation
          ? 'Không an toàn'
          : 'An toàn';
  const deviceSafetyColor = !deviceSecurity
    ? amber
    : isDeviceSafe
      ? green
      : red;
  const appVersion = Application.nativeApplicationVersion ?? '1.0.0';
  const computedAttendanceRate =
    attendanceSummary &&
    attendanceSummary.presentCount +
      attendanceSummary.lateCount +
      attendanceSummary.absentCount +
      attendanceSummary.excusedCount >
      0
      ? Math.round(
          ((attendanceSummary.presentCount +
            attendanceSummary.lateCount +
            attendanceSummary.excusedCount) /
            (attendanceSummary.presentCount +
              attendanceSummary.lateCount +
              attendanceSummary.absentCount +
              attendanceSummary.excusedCount)) *
            100,
        )
      : 0;
  const deviceMatched =
    myDeviceState.status === 'loaded' &&
    myDeviceState.device?.deviceId === myDeviceState.currentDeviceId;

  if (isAuthLoading) {
    return (
      <DluWatermarkBackground style={[styles.loadingScreen, { paddingTop: insets.top }]}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </DluWatermarkBackground>
    );
  }

  if (!token) {
    return (
      <DluWatermarkBackground style={[styles.loadingScreen, { paddingTop: insets.top }]}>
        <Text style={styles.authStateMessage}>
          Phiên đăng nhập không còn hiệu lực.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.replace('/login')}
        >
          <Text style={styles.authStateAction}>Đăng nhập lại</Text>
        </Pressable>
      </DluWatermarkBackground>
    );
  }

  return (
    <DluWatermarkBackground style={styles.screen}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom, 14) + 18 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View style={styles.headerTitleGroup}>
            <DluLogo size={34} />
            <Text style={styles.headerTitle}>CÀI ĐẶT</Text>
          </View>
        </View>

        <AnimatedEntrance delay={60} duration={340}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Mở thông tin cá nhân chi tiết"
            onPress={() => router.push('/profile/details')}
            style={({ pressed }) => [styles.profileCard, pressed && styles.rowPressed]}
          >
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{profileName.trim().charAt(0).toLocaleUpperCase()}</Text>
            </View>
            <View style={styles.profileCopy}>
              <Text style={styles.profileName} numberOfLines={1}>{profileName}</Text>
              <Text style={styles.profileMeta}>MSSV: {profileCode}</Text>
              <Text style={styles.profileMeta}>Vai trò: {roleLabel}</Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={20} color="#7C8D81" />
          </Pressable>
        </AnimatedEntrance>

        <AnimatedEntrance delay={120} duration={360}>
          <Text style={styles.kpiContext}>{`THỐNG KÊ ${currentSemester.shortLabel}`}</Text>
          <View style={styles.statisticsRow}>
          <StatisticCard
            label="Tỷ lệ tham gia"
            value={attendanceSummary ? `${computedAttendanceRate}%` : '—'}
            color="#176B45"
            progress={attendanceSummary ? computedAttendanceRate : 0}
            onPress={() =>
              router.push({
                pathname: '/(tabs)/history',
                params: {
                  filter: 'attended',
                  from: 'profile',
                  semester: currentSemester.key,
                },
              })
            }
          />
          <StatisticCard
            label="Đã điểm danh"
            value={attendanceSummary ? attendanceSummary.presentCount + attendanceSummary.lateCount : '—'}
            color="#176B45"
            progress={
              attendanceSummary?.totalSessions
                ? ((attendanceSummary.presentCount + attendanceSummary.lateCount) /
                    attendanceSummary.totalSessions) *
                  100
                : 0
            }
            onPress={() =>
              router.push({
                pathname: '/(tabs)/history',
                params: {
                  filter: 'attended',
                  from: 'profile',
                  semester: currentSemester.key,
                },
              })
            }
          />
          <StatisticCard
            label="Vắng"
            value={attendanceSummary?.absentCount ?? '—'}
            color="#E5484D"
            progress={
              attendanceSummary?.totalSessions
                ? (attendanceSummary.absentCount / attendanceSummary.totalSessions) * 100
                : 0
            }
            onPress={() =>
              router.push({
                pathname: '/(tabs)/history',
                params: {
                  filter: 'absent',
                  from: 'profile',
                  semester: currentSemester.key,
                },
              })
            }
          />
          </View>
        </AnimatedEntrance>

        <Text style={styles.sectionTitle}>QUYỀN TRUY CẬP</Text>
        <View style={styles.sectionCard}>
          <StatusRow
            icon="map-marker"
            label="Vị trí (GPS)"
            value={gpsLabel}
            statusColor={gpsState === 'granted' ? green : gpsState === 'unknown' ? amber : red}
            onPress={() => void handleGpsPress()}
          />
          <View style={styles.divider} />
          <StatusRow
            icon="wifi"
            label="Wi‑Fi"
            value={wifiLabel}
            statusColor={wifiConnected ? green : wifiConnected === null ? amber : red}
            onPress={() => void handleWifiPress()}
          />
          <View style={styles.divider} />
          <StatusRow
            icon="bluetooth"
            label="Bluetooth"
            value={bluetoothLabel}
            statusColor={
              Platform.OS === 'web'
                ? amber
                : bluetoothState === 'PoweredOn'
                ? green
                : bluetoothState === 'PoweredOff' ||
                    bluetoothState === 'Unknown' ||
                    bluetoothState === 'NativeModuleUnavailable'
                  ? amber
                  : red
            }
            onPress={() => void handleBluetoothPress()}
          />
        </View>

        <Text style={styles.sectionTitle}>THÔNG TIN THIẾT BỊ</Text>
        <View style={styles.sectionCard}>
          <View style={styles.deviceBindingHeader}>
            <MaterialCommunityIcons
              name="shield-link-variant"
              size={15}
              color="#176B45"
            />
            <Text style={styles.deviceBindingTitle}>Thiết bị gắn với tài khoản</Text>
          </View>
          {myDeviceState.status === 'loading' ? (
            <ActivityIndicator
              style={styles.deviceBindingLoading}
              size="small"
              color={COLORS.primary}
            />
          ) : myDeviceState.status === 'error' ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => void loadMyDevice()}
              style={styles.deviceBindingMessage}
            >
              <Text style={styles.deviceBindingError}>
                Không tải được trạng thái thiết bị. Chạm để thử lại.
              </Text>
            </Pressable>
          ) : myDeviceState.device ? (
            <>
              <DeviceRow
                icon="cellphone"
                label="Model"
                value={myDeviceState.device.model ?? myDeviceState.device.platform}
              />
              <View style={[styles.deviceRow, styles.deviceIdRow]}>
                <View style={styles.deviceRowLabel}>
                  <MaterialCommunityIcons name="identifier" size={15} color="#5D7063" />
                  <Text style={styles.deviceLabel}>Mã thiết bị</Text>
                </View>
                <View style={styles.deviceIdActions}>
                  <Text
                    style={[styles.deviceValue, styles.deviceIdValue, styles.monoValue]}
                    numberOfLines={1}
                  >
                    {truncateDeviceId(myDeviceState.device.deviceId)}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Sao chép mã thiết bị"
                    onPress={async () => {
                      await Clipboard.setStringAsync(myDeviceState.device!.deviceId);
                      appAlert('Đã sao chép', 'Mã thiết bị đã được sao chép.');
                    }}
                    style={styles.copyButton}
                  >
                    <MaterialCommunityIcons name="content-copy" size={16} color={COLORS.primary} />
                  </Pressable>
                </View>
              </View>
              <View style={styles.deviceRow}>
                <View style={styles.deviceRowLabel}>
                  <MaterialCommunityIcons name="shield-check" size={15} color="#5D7063" />
                  <Text style={styles.deviceLabel}>Trạng thái</Text>
                </View>
                <Badge
                  label={
                    myDeviceState.device.trustStatus === 'TRUSTED'
                      ? 'Đã tin cậy'
                      : myDeviceState.device.trustStatus === 'BLOCKED'
                        ? 'Đã chặn'
                        : 'Chờ xác minh'
                  }
                  color={myDeviceState.device.trustStatus === 'TRUSTED' ? '#176B45' : '#A56A00'}
                  background={myDeviceState.device.trustStatus === 'TRUSTED' ? '#E9F4ED' : '#FFF4DB'}
                />
              </View>
              {deviceMatched && myDeviceState.device.trustStatus === 'TRUSTED' ? (
                <Text style={styles.deviceMatchedMessage}>Thiết bị hiện tại đã được liên kết</Text>
              ) : null}
            </>
          ) : (
            <Text style={styles.deviceBindingMessage}>
              Chưa có thiết bị được gắn với tài khoản.
            </Text>
          )}
          {deviceBindingRequest ? (
            <View style={styles.bindingRequestStatus}>
              <Text style={styles.deviceLabel}>
                Yêu cầu gần nhất:{' '}
                {deviceBindingRequest.status === 'PENDING'
                  ? 'Đang chờ Giảng viên phụ trách lớp (nếu được ủy quyền) hoặc Admin duyệt'
                  : deviceBindingRequest.status === 'APPROVED'
                    ? 'Đã được duyệt'
                    : 'Đã bị từ chối'}
              </Text>
              {deviceBindingRequest.status === 'REJECTED' &&
              deviceBindingRequest.reviewerNote ? (
                <Text style={styles.deviceBindingError}>
                  Ghi chú: {deviceBindingRequest.reviewerNote}
                </Text>
              ) : null}
            </View>
          ) : null}
          {deviceBindingRequest?.status !== 'PENDING' &&
          myDeviceState.status === 'loaded' &&
          (myDeviceState.device?.deviceId !== myDeviceState.currentDeviceId || deviceMatched) ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowBindingRequestModal(true)}
              style={({ pressed }) => [
                deviceMatched
                  ? styles.bindingRequestSecondaryButton
                  : styles.bindingRequestButton,
                pressed && styles.rowPressed,
              ]}
            >
              <Text
                style={
                  deviceMatched
                    ? styles.bindingRequestSecondaryButtonText
                    : styles.bindingRequestButtonText
                }
              >
                {deviceMatched ? 'Yêu cầu đổi thiết bị' : 'Yêu cầu gắn thiết bị hiện tại'}
              </Text>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" onPress={handleSafetyPress} style={({ pressed }) => [styles.deviceRow, pressed && styles.rowPressed]}>
            <View style={styles.deviceRowLabel}>
              <MaterialCommunityIcons name="shield-check-outline" size={15} color="#5D7063" />
              <Text style={styles.deviceLabel}>Trạng thái thiết bị</Text>
            </View>
            <Badge
              label={deviceSafetyLabel}
              color={deviceSafetyColor}
              background={isDeviceSafe ? '#E9F4ED' : deviceSafetyColor === '#A56A00' ? '#FFF4DB' : '#FDEAE8'}
            />
          </Pressable>
        </View>

        <Text style={styles.sectionTitle}>ỨNG DỤNG</Text>
        <View style={styles.sectionCard}>
          <DeviceRow icon="application-outline" label="Phiên bản app" value={appVersion} />
        </View>

        <Pressable
          accessibilityRole="button"
          onPress={handleLogout}
          disabled={isLoggingOut}
          style={({ pressed }) => [styles.logoutButton, pressed && styles.logoutPressed]}
        >
          {isLoggingOut ? <ActivityIndicator size="small" color="#C2413A" /> : null}
          <Text style={styles.logoutText}>{isLoggingOut ? 'Đang đăng xuất...' : 'Đăng xuất'}</Text>
        </Pressable>
      </ScrollView>

      <ConfirmDialog
        visible={showLogoutConfirm}
        title="Xác nhận đăng xuất"
        message="Bạn có chắc muốn đăng xuất khỏi tài khoản này?"
        confirmText="Đăng xuất"
        cancelText="Hủy"
        loading={isLoggingOut}
        onConfirm={confirmLogout}
        onCancel={() => setShowLogoutConfirm(false)}
      />
      <Modal
        visible={showBindingRequestModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowBindingRequestModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.bindingRequestModal}>
            <Text style={styles.bindingRequestModalTitle}>
              Yêu cầu gắn thiết bị
            </Text>
            <Text style={styles.bindingRequestModalDescription}>
              Khi được duyệt, thiết bị sẽ được gắn và tin cậy lâu dài. Các kiểm
              tra GPS, attestation và bảo mật vẫn được áp dụng khi điểm danh.
            </Text>
            <TextInput
              accessibilityLabel="Lý do yêu cầu gắn thiết bị"
              value={bindingRequestReason}
              onChangeText={setBindingRequestReason}
              placeholder="Nhập lý do (ví dụ: đổi điện thoại)"
              maxLength={500}
              multiline
              editable={!isSubmittingBindingRequest}
              style={styles.bindingRequestInput}
            />
            <View style={styles.bindingRequestActions}>
              <Pressable
                accessibilityRole="button"
                disabled={isSubmittingBindingRequest}
                onPress={() => setShowBindingRequestModal(false)}
                style={styles.bindingRequestCancel}
              >
                <Text style={styles.bindingRequestCancelText}>Hủy</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={isSubmittingBindingRequest}
                onPress={() => void submitDeviceBindingRequest()}
                style={styles.bindingRequestButton}
              >
                {isSubmittingBindingRequest ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.bindingRequestButtonText}>Gửi yêu cầu</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </DluWatermarkBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F6FAF7' },
  loadingScreen: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#F6FAF7' },
  authStateMessage: { color: '#18382A', fontSize: 14, marginBottom: 12 },
  authStateAction: { color: COLORS.primary, fontSize: 14, fontWeight: '700' },
  content: { paddingHorizontal: 14, gap: 8 },
  header: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  headerTitle: { color: '#18382A', fontSize: 18, fontWeight: '800', letterSpacing: 0.5 },
  headerTitleGroup: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 15, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DDE9E0', marginBottom: 6 },
  avatar: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E9F4ED', borderWidth: 2, borderColor: '#E9F4ED' },
  avatarText: { color: COLORS.primary, fontSize: 25, fontWeight: '800' },
  profileCopy: { flex: 1, gap: 3 },
  profileName: { color: '#18382A', fontSize: 14, fontWeight: '800' },
  profileMeta: { color: '#657169', fontSize: 10 },
  kpiContext: { color: '#657169', fontSize: 12, fontWeight: '600', letterSpacing: 0.6, marginTop: 4 },
  statisticsRow: { flexDirection: 'row', gap: 6, marginBottom: 2 },
  statisticCard: { flex: 1, minHeight: 96, paddingHorizontal: 2, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: '#DDE9E0', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  statisticRing: { width: 62, height: 62, alignItems: 'center', justifyContent: 'center' },
  statisticLabel: { marginTop: 4, minHeight: 18, fontSize: 8, lineHeight: 10, fontWeight: '700', textAlign: 'center' },
  statisticValue: { fontSize: 15, lineHeight: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  statisticValueInRing: { position: 'absolute', textAlign: 'center' },
  sectionTitle: { marginTop: 7, marginBottom: 2, color: '#657169', fontSize: 12, fontWeight: '600', letterSpacing: 0.6, textTransform: 'uppercase' },
  sectionCard: { paddingHorizontal: 11, borderRadius: 13, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DDE9E0' },
  deviceBindingHeader: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 7, borderBottomWidth: 1, borderBottomColor: '#E8EFEA' },
  deviceBindingTitle: { color: '#18382A', fontSize: 10, fontWeight: '700' },
  deviceBindingLoading: { marginVertical: 12 },
  deviceBindingMessage: { paddingVertical: 10 },
  deviceBindingError: { color: '#C2413A', fontSize: 10, fontWeight: '600' },
  bindingRequestStatus: { gap: 4, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#DDE9E0' },
  bindingRequestButton: { minHeight: 38, marginVertical: 8, paddingHorizontal: 12, borderRadius: 9, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  bindingRequestButtonText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  bindingRequestSecondaryButton: { minHeight: 38, marginVertical: 8, paddingHorizontal: 12, borderRadius: 9, borderWidth: 1, borderColor: '#A8D5BA', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  bindingRequestSecondaryButtonText: { color: '#176B45', fontSize: 10, fontWeight: '700' },
  deviceMatchedMessage: { color: '#176B45', fontSize: 10, fontWeight: '700', paddingVertical: 7 },
  deviceIdRow: { gap: 4 },
  deviceIdActions: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 2,
  },
  deviceIdValue: { maxWidth: 'none', flexShrink: 1 },
  copyButton: {
    width: 24,
    height: 28,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  badge: { maxWidth: '58%', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 4 },
  badgeText: { fontSize: 9, fontWeight: '700', textAlign: 'right' },
  modalBackdrop: { flex: 1, padding: 22, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  bindingRequestModal: { padding: 16, borderRadius: 14, backgroundColor: '#FFFFFF', gap: 12 },
  bindingRequestModalTitle: { color: '#18382A', fontSize: 15, fontWeight: '800' },
  bindingRequestModalDescription: { color: '#5D7063', fontSize: 11, lineHeight: 16 },
  bindingRequestInput: { minHeight: 86, padding: 10, borderWidth: 1, borderColor: '#C9D8CE', borderRadius: 8, color: '#18382A', textAlignVertical: 'top' },
  bindingRequestActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 9 },
  bindingRequestCancel: { minHeight: 38, paddingHorizontal: 14, justifyContent: 'center' },
  bindingRequestCancelText: { color: '#5D7063', fontSize: 10, fontWeight: '700' },
  statusRow: { minHeight: 39, flexDirection: 'row', alignItems: 'center', gap: 9 },
  rowPressed: { opacity: 0.65 },
  statusLabel: { flex: 1, color: '#34443A', fontSize: 10, fontWeight: '600' },
  statusBadge: { maxWidth: '55%', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 4 },
  statusValue: { fontSize: 9, fontWeight: '700', textAlign: 'right' },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: '#DDE9E0' },
  deviceRow: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  deviceRowLabel: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  deviceLabel: { color: '#5D7063', fontSize: 10 },
  deviceValue: { maxWidth: '54%', color: '#34443A', fontSize: 9, fontWeight: '600', textAlign: 'right' },
  monoValue: { fontFamily: Fonts.mono, fontSize: 9 },
  appVersionValue: { fontVariant: ['tabular-nums'] },
  logoutButton: { minHeight: 40, marginTop: 8, borderRadius: 9, borderWidth: 1, borderColor: '#F3B6B2', backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  logoutPressed: { backgroundColor: '#FFF5F4' },
  logoutText: { color: '#C2413A', fontSize: 11, fontWeight: '800' },
});
