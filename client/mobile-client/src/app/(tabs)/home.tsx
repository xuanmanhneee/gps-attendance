import * as Location from 'expo-location';
import { httpClient } from '../../api/http';
import {
  serverNow,
  REVIEW_RESOLUTION_WINDOW_MS,
  AttendanceSessionErrorCode,
  attendanceSummary,
  attendanceBucket,
  type AttendanceNotice,
} from '@gps-attendance/shared';
import { CameraView, Camera } from 'expo-camera';
import { DeviceKeyUnavailable } from '../../services/device-proof';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  TextInput,
  Alert,
  FlatList,
  Modal,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import type {
  AttendanceCheckInReason,
  MyAttendanceSessionResponse,
  ParticipantSessionStatus,
} from '@gps-attendance/attendance-client';
import {
  canCheckIn,
  getParticipantSessionStatus,
} from '@gps-attendance/attendance-client';
import {
  ApiError,
  AttendanceReviewErrorCode,
  isRetryableApiError,
} from '@gps-attendance/shared';
import { useAuth } from '../../context/auth-context';

import { useIsFocused } from '@react-navigation/native';
import { attendanceApi, prefetchEnabled } from '../../api/attendance.api';
import { prepareIntegrity } from '../../services/integrity';
import { useNow } from '../../hooks/use-now';
import {
  ensureLocationPermission,
  getCurrentLocation,
  LocationPermissionError,
} from '../../services/location';
import { colors } from '../../../theme';

function getParticipantSessionStatusLabel(
  status: ParticipantSessionStatus,
): string {
  switch (status) {
    case 'review':
      return 'Chờ duyệt';

    case 'locked':
      return 'Đã chốt vắng';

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

    case 'review':
      return 'Chờ duyệt';

    case 'locked':
      return 'Đã chốt vắng';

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
  }
}

function getCheckInFailureMessage(reasons: AttendanceCheckInReason[]): string {
  return reasons
    .map((reason) => {
      switch (reason) {
        case 'INVALID_QR':
          return 'Mã QR sai hoặc đã hết hạn. Hãy quét mã mới của phiên này.';
        case 'UNCERTAIN_BOUNDARY':
          return 'GPS ở sát ranh giới. Hãy quét QR tại buổi điểm danh.';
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

        case 'INVALID_DEVICE_PROOF':
          return 'Không xác minh được chữ ký thiết bị. Hãy đăng nhập lại.';

        case 'DEVICE_BLOCKED':
          return 'Thiết bị này đã bị chặn. Vui lòng liên hệ người tổ chức.';

        case 'DEVICE_UNVERIFIED':
          return 'Thiết bị chưa được xác minh. Lượt điểm danh đang chờ duyệt.';

        case 'RISK_REVIEW':
          return 'Lượt điểm danh cần xét duyệt. Xem cảnh báo trong Tài khoản.';
        case 'DEVICE_SHARED':
          return 'Thiết bị này từng được dùng cho tài khoản khác.';

        case 'INTEGRITY_UNAVAILABLE':
          return 'Thiết bị không xác minh được độ tin cậy.';

        case 'INTEGRITY_FAILED':
          return 'Thiết bị hoặc ứng dụng không vượt qua kiểm tra an toàn.';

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
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
    return;
  }

  Alert.alert(title, message);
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
      return {
        container: styles.statusAbsent,
        text: styles.statusAbsentText,
      };

    case 'locked':
    case 'review':
    case 'pending':
      return {
        container: styles.statusPending,
        text: styles.statusPendingText,
      };

    case 'closed':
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
  const { user } = useAuth();
  if (!user?.permissions.includes('session.mine'))
    return <Text>Bạn không có quyền xem danh sách phiên.</Text>;
  return <SessionList key={JSON.stringify([user.code, user.permissions])} />;
}

function SessionList() {
  const [mode, setMode] = useState<
    'current' | 'day' | 'week' | 'history' | 'report'
  >('current');
  const [day, setDay] = useState(() => new Date(serverNow()));
  const [notices, setNotices] = useState<AttendanceNotice[]>([]);
  const [inbox, showInbox] = useState(false);
  const [syncVersion, resync] = useState(0);
  const [noticeError, setNoticeError] = useState(false);
  const [selected, setSelected] = useState<MyAttendanceSessionResponse | null>(
    null,
  );
  const [reportReady, setReportReady] = useState(false);
  const [network, setNetwork] = useState('Đang kiểm tra kết nối…');
  const [listError, setListError] = useState('');
  const [permission, setPermission] = useState('');
  const [range, setRange] = useState<{ from?: string; until?: string }>({});
  const [fromInput, setFromInput] = useState('');
  const [untilInput, setUntilInput] = useState('');
  const [filter, setFilter] = useState('');
  const [more, setMore] = useState(false);
  const [paging, setPaging] = useState(false);
  const request = useRef(0);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [gps, setGps] = useState('');
  const [followUp, setFollowUp] = useState<{
    id: number;
    scan: boolean;
    message: string;
  } | null>(null);
  const [locationGranted, setLocationGranted] = useState<boolean | null>(null);

  const { user, registration, retryRegistration } = useAuth();
  const checkIn = user?.permissions.includes('attendance.checkin');
  const readNotices = user?.permissions.includes('notice.read');

  const [scanId, setScanId] = useState<number | null>(null);
  const scanned = useRef(false);
  const busy = useRef(false);
  const generation = useRef(0);
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(
    AppState.currentState === 'active',
  );
  const clearPreparation = useCallback(() => {
    generation.current++;
    scanned.current = true;
    attendanceApi.cancelPreparation();
    setScanId(null);
    setExpanded(null);
    setGps('');
  }, []);
  useEffect(() => {
    if (!focused) return;
    setForeground(AppState.currentState === 'active');
    const subscription = AppState.addEventListener('change', (state) => {
      setForeground(state === 'active');
      if (state !== 'active') clearPreparation();
    });
    return () => {
      subscription.remove();
      clearPreparation();
    };
  }, [focused, clearPreparation]);
  const [sessions, setSessions] = useState<MyAttendanceSessionResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [checkingInId, setCheckingInId] = useState<number | null>(null);

  // Mốc thời gian của các phiên: useNow re-render đúng lúc đồng hồ đi qua
  // openAt/closeAt (và khi app trở lại foreground).
  const boundaries = useMemo(
    () =>
      (selected ? [selected] : sessions).flatMap((session) => [
        session.openAt,
        session.closeAt,
        ...(session.myAttendance.reviewState === 'pending' ||
        session.provisional
          ? [
              new Date(
                Date.parse(session.closeAt) + REVIEW_RESOLUTION_WINDOW_MS,
              ).toISOString(),
            ]
          : []),
      ]),
    [sessions, selected],
  );
  const now = useNow(boundaries);
  const syncedAtRef = useRef(now);

  useEffect(() => {
    if (!readNotices) return;
    let active = true,
      busy = false;
    async function sync() {
      if (busy || AppState.currentState === 'background') return;
      busy = true;
      try {
        const rows = await httpClient.get<AttendanceNotice[]>(
          '/v2/attendance-sessions/notices',
        );
        if (active) {
          setNotices(rows);
          setNoticeError(false);
          setNetwork('Đã kết nối máy chủ');
          setSelected((item) =>
            item
              ? (rows.find((row) => row.session.id === item.id)?.session ??
                null)
              : null,
          );
        }
      } catch {
        if (active) {
          setNoticeError(true);
          setNetwork(
            'Không tải được thông báo. Kiểm tra mạng và kéo xuống thử lại.',
          );
        }
      } finally {
        busy = false;
      }
    }
    void sync();
    const timer = setInterval(sync, 60000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sync();
    });
    return () => {
      active = false;
      clearInterval(timer);
      sub.remove();
    };
  }, [syncVersion, readNotices]);
  useEffect(() => {
    let active = true;
    async function check() {
      try {
        const [permissions, enabled] = await Promise.all([
          Location.getForegroundPermissionsAsync(),
          Location.hasServicesEnabledAsync(),
        ]);
        if (active) setLocationGranted(permissions.granted);
        if (active)
          setPermission(
            !enabled
              ? 'Hãy bật định vị GPS'
              : permissions.granted
                ? 'Đã cấp quyền vị trí'
                : 'Cấp quyền vị trí chính xác để điểm danh',
          );
      } catch {
        if (active) setPermission('Không kiểm tra được quyền vị trí');
      }
    }
    void check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [expanded, focused]);
  const fetchSessions = useCallback(async () => {
    const version = ++request.current;
    if (mode === 'report') {
      const rows: MyAttendanceSessionResponse[] = [];
      let before: number | undefined;
      while (version === request.current) {
        const page = await attendanceApi.getSessions({
          scope: 'report',
          limit: 100,
          before,
          ...range,
        });
        if (version !== request.current) return;
        if (before !== undefined && page.some((item) => item.id >= before!))
          throw new Error('Trang dữ liệu không hợp lệ');
        rows.push(...page);
        if (page.length < 100) break;
        before = page[page.length - 1].id;
      }
      if (version === request.current) {
        setListError('');
        setReportReady(true);
        setSessions(rows);
        setNetwork('Đã kết nối máy chủ');
      }
      return;
    }
    const from = new Date(day);
    from.setHours(0, 0, 0, 0);
    if (mode === 'week')
      from.setDate(from.getDate() - ((from.getDay() + 6) % 7));
    const until = new Date(from);
    until.setDate(from.getDate() + (mode === 'week' ? 7 : 1));
    const rows = await attendanceApi.getSessions(
      mode === 'history'
        ? { scope: 'history', limit: 21 }
        : mode === 'current'
          ? { scope: 'current' }
          : {
              scope: 'calendar',
              from: from.toISOString(),
              until: until.toISOString(),
            },
    );
    if (version !== request.current) return;
    setListError('');
    setNetwork('Đã kết nối máy chủ');
    setMore(mode === 'history' && rows.length > 20);
    setSessions(
      mode === 'history'
        ? rows.slice(0, 20)
        : rows.sort((a, b) => Date.parse(a.openAt) - Date.parse(b.openAt)),
    );
  }, [mode, day, range]);

  async function nextPage() {
    if (paging || !sessions.length) return;
    const version = request.current;
    setPaging(true);
    try {
      const rows = await attendanceApi.getSessions({
        scope: 'history',
        before: sessions[sessions.length - 1].id,
        limit: 21,
      });
      if (version === request.current) {
        setSessions((old) => [...old, ...rows.slice(0, 20)]);
        setMore(rows.length > 20);
      }
    } catch {
      showAlert('Chưa tải được lịch sử', 'Hãy kiểm tra kết nối và thử lại.');
    } finally {
      setPaging(false);
    }
  }

  useEffect(() => {
    if (mode !== 'current') return;
    const timer = setInterval(
      () => void fetchSessions().catch(() => {}),
      60000,
    );
    return () => clearInterval(timer);
  }, [mode, fetchSessions]);

  const loadSessions = useCallback(async () => {
    try {
      await fetchSessions();
    } catch (error) {
      const message =
        error instanceof ApiError &&
        error.code === AttendanceSessionErrorCode.RECORD_UNAVAILABLE
          ? 'Thiếu dữ liệu điểm danh. Hãy báo giảng viên đối soát phiên.'
          : 'Không tải được danh sách phiên. Kiểm tra kết nối và kéo xuống thử lại.';
      setListError(message);
      setNetwork(message);
      Alert.alert('Chưa tải được dữ liệu', message);
    }
  }, [fetchSessions]);

  useEffect(() => {
    setSelected(null);
    setListError('');
    setFollowUp(null);
    if (mode === 'report') {
      setReportReady(false);
      setLoading(true);
    }
    setSessions([]);
    setMore(false);
    setExpanded(null);
    clearPreparation();
    let active = true;
    loadSessions().finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [loadSessions, mode, clearPreparation]);

  // Trạng thái phiên (pending/open/closed) do server tính theo giờ của server,
  // nên khi qua mốc openAt/closeAt phải hỏi lại server — không tự tính ở client
  // để tránh lệch giờ máy và lặp lại đúng loại logic đã gây bug 'cancelled'.
  useEffect(() => {
    if (syncedAtRef.current === now) {
      return;
    }

    syncedAtRef.current = now;
    if (selected) resync((v) => v + 1);

    // Đồng bộ nền: lỗi mạng ở đây không alert vì người dùng không chủ động gọi.
    void fetchSessions().catch(() => {});
  }, [now, fetchSessions, selected]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    resync((v) => v + 1);

    try {
      await loadSessions();
    } finally {
      setRefreshing(false);
    }
  }, [loadSessions]);

  const openCamera = useCallback(
    async (id: number) => {
      if (!checkIn || busy.current || !focused) return;
      try {
        const camera = await Camera.getCameraPermissionsAsync();
        if (
          !camera.granted &&
          !(await Camera.requestCameraPermissionsAsync()).granted
        )
          throw new Error();
        if (busy.current || AppState.currentState !== 'active') return;
        setExpanded((current) => (current === id ? current : null));
        scanned.current = false;
        setScanId(id);
      } catch {
        showAlert(
          'Camera chưa sẵn sàng',
          'Cho phép truy cập camera trong cài đặt hoặc gặp giảng viên tại buổi điểm danh.',
        );
      }
    },
    [focused, checkIn],
  );

  const handleCheckIn = useCallback(
    async (sessionId: number, qrToken?: string, requestReview = false) => {
      if (
        !checkIn ||
        busy.current ||
        !focused ||
        AppState.currentState !== 'active'
      ) {
        return;
      }

      if (locationGranted === false) {
        try {
          await ensureLocationPermission();
          setLocationGranted(true);
          showAlert(
            'Đã cấp quyền vị trí',
            'Kiểm tra GPS rồi bấm điểm danh khi sẵn sàng.',
          );
        } catch {
          showAlert(
            'Cần quyền vị trí',
            'Hãy bật vị trí chính xác trong cài đặt. Nếu máy không lấy được GPS, hãy gặp giảng viên.',
          );
        }
        return;
      }
      busy.current = true;
      const attempt = ++generation.current;
      setCheckingInId(sessionId);
      setGps('');

      try {
        const result = await attendanceApi.checkIn(
          sessionId,
          qrToken,
          requestReview,
        );
        if (attempt !== generation.current) return;
        if (registration?.error && result.status !== 'REJECTED')
          retryRegistration();

        if (result.status === 'ACTION_REQUIRED') {
          const scan = result.nextStep === 'SCAN_QR';
          const message = scan
            ? 'GPS chưa đủ chính xác. Quét mã QR tại buổi điểm danh. Chưa gửi yêu cầu duyệt.'
            : getCheckInFailureMessage(result.reasons) +
              ' Nếu không thể tự điểm danh, hãy gặp giảng viên.';
          setFollowUp({ id: sessionId, scan, message });
          if (scan && Platform.OS === 'android') {
            Alert.alert('Xác minh bằng QR', message, [
              { text: 'Để sau', style: 'cancel' },
              {
                text: 'Quét QR',
                onPress: () => {
                  if (generation.current === attempt)
                    void openCamera(sessionId);
                },
              },
            ]);
          } else showAlert('Cần xác minh thêm', message);
          return;
        }
        resync((v) => v + 1);
        if (result.status === 'VALID' || result.status === 'REVIEW') {
          setFollowUp(null);
          // Bỏ phản hồi danh sách cũ đang trên đường về, kể cả khi mở từ thông báo.
          request.current++;
          const update = (
            item: MyAttendanceSessionResponse,
          ): MyAttendanceSessionResponse =>
            item.id !== sessionId
              ? item
              : {
                  ...item,
                  myAttendance:
                    result.status === 'VALID'
                      ? { status: 'present', checkedInAt: null }
                      : { ...item.myAttendance, reviewState: 'pending' },
                };
          setSessions((rows) => rows.map(update));
          setSelected((item) => (item ? update(item) : null));
          void fetchSessions().catch(() =>
            setNetwork('Đã gửi. Kéo xuống để cập nhật kết quả từ máy chủ.'),
          );
          if (result.status === 'VALID') {
            showAlert(
              'Điểm danh thành công',
              'Bạn đã được ghi nhận điểm danh.',
            );
            return;
          }
        }

        showAlert(
          result.status === 'REVIEW'
            ? 'Đã gửi yêu cầu xác nhận'
            : 'Điểm danh thất bại',
          result.status === 'REVIEW'
            ? 'Hãy gặp giảng viên và xuất trình mã người tham gia. Bạn chưa được ghi nhận có mặt.'
            : getCheckInFailureMessage(result.reasons),
        );
      } catch (error) {
        if (attempt !== generation.current) return;
        if (error instanceof DeviceKeyUnavailable) {
          showAlert(
            'Không thể ký điểm danh',
            'Hãy dùng bản cài Android hoặc iOS có hỗ trợ khóa thiết bị và mở khóa điện thoại.',
          );
        } else if (error instanceof LocationPermissionError) {
          showAlert(
            'Chưa có quyền vị trí',
            'Vui lòng cấp quyền truy cập vị trí để điểm danh.',
          );
        } else if (
          error instanceof ApiError &&
          (error.code === AttendanceReviewErrorCode.RECORD_LOCKED ||
            error.code === AttendanceReviewErrorCode.ALREADY_CHECKED_IN)
        ) {
          showAlert(
            'Đã có kết quả điểm danh',
            'Lượt điểm danh này đã được chốt. Vui lòng kiểm tra kết quả mới nhất.',
          );
          await loadSessions();
        } else if (isRetryableApiError(error)) {
          resync((v) => v + 1);
          try {
            await fetchSessions();
            if (attempt === generation.current)
              showAlert(
                'Đã tải lại danh sách',
                'Kiểm tra trạng thái phiên trước khi thử lại. Ứng dụng không tự gửi lại.',
              );
          } catch {
            showAlert(
              'Chưa xác nhận được kết quả',
              'Hãy tải lại danh sách khi có mạng trước khi thử lại.',
            );
          }
        } else {
          showAlert('Điểm danh thất bại', 'Không thể thực hiện điểm danh.');
        }
      } finally {
        busy.current = false;
        setCheckingInId(null);
      }
    },
    [
      focused,
      checkIn,
      registration,
      retryRegistration,
      loadSessions,
      fetchSessions,
      openCamera,
      locationGranted,
    ],
  );

  const bucket = (item: MyAttendanceSessionResponse) =>
    item.status === 'open' &&
    item.myAttendance.status === 'absent' &&
    !item.myAttendance.reviewState
      ? 'unmarked'
      : attendanceBucket(item.myAttendance);
  const filtered =
    mode === 'report' && filter
      ? sessions.filter((item) => bucket(item) === filter)
      : sessions;
  const visible = selected ? [selected] : filtered;
  const available = visible.filter(
    (item) =>
      checkIn && canCheckIn(getParticipantSessionStatus(item), item.status),
  );
  const warm = prefetchEnabled && focused && foreground && available.length > 0;
  // Chỉ chuẩn bị một phiên. Nếu có nhiều phiên, đợi người dùng chọn.
  const homeId =
    warm && available.length === 1 && !available[0].myAttendance.reviewState
      ? available[0].id
      : null;
  const target = scanId ?? expanded ?? homeId;
  const ready =
    focused &&
    foreground &&
    target !== null &&
    available.some((item) => item.id === target);
  const showGps = useCallback(
    async (id: number, manual: boolean, share: boolean) => {
      const version = generation.current;
      try {
        if (share) {
          if (manual) await ensureLocationPermission();
          else if (!(await Location.getForegroundPermissionsAsync()).granted)
            return;
        }
        if (
          version !== generation.current ||
          busy.current ||
          AppState.currentState !== 'active'
        )
          return;
        setGps('Đang chuẩn bị vị trí…');
        const loc = await (share
          ? attendanceApi.prepareSession(id)
          : getCurrentLocation());
        if (version === generation.current) {
          const accuracy = Math.round(loc.accuracy);
          setGps(
            'suggestQr' in loc && loc.suggestQr
              ? 'GPS yếu (±' + accuracy + ' m). Hãy quét QR để xác minh ngay.'
              : 'Sai số GPS khoảng ' +
                  accuracy +
                  ' m. Máy chủ sẽ kiểm tra lại khi gửi.',
          );
        }
      } catch {
        if (version === generation.current)
          setGps(
            'Bật vị trí chính xác và thử lại. Nếu không lấy được GPS, hãy gặp giảng viên.',
          );
      }
    },
    [],
  );
  useEffect(() => {
    if (!focused || busy.current) return;
    generation.current++;
    setGps('');
    if (!ready || target === null) {
      attendanceApi.cancelPreparation();
      return;
    }
    attendanceApi.openSession(
      target,
      scanId !== null ? 'camera' : expanded !== null ? 'detail' : 'home',
    );
    if (prefetchEnabled && locationGranted) void showGps(target, false, true);
  }, [focused, ready, target, scanId, expanded, locationGranted, showGps]);

  useEffect(() => {
    if (warm) {
      attendanceApi.warmDevice();
      void prepareIntegrity();
    }
  }, [warm, target]);

  const totals = (temporary: boolean) => {
    const rows = filtered.filter((item) => !!item.provisional === temporary);
    const result = attendanceSummary(
      rows.map((item) =>
        bucket(item) === 'unmarked'
          ? { ...item.myAttendance, reviewState: 'unmarked' as const }
          : item.myAttendance,
      ),
    );
    const rate = (n: number | null) =>
      n === null ? '—' : (n * 100).toFixed(1) + '%';
    return (
      <Text>
        {temporary ? 'Tạm tính' : 'Đã chốt'} · {result.total} phiên · Có mặt{' '}
        {result.present} · Muộn {result.late} · Vắng {result.absent} · Có phép{' '}
        {result.excused} · Chờ duyệt {result.pending} · Chưa điểm danh{' '}
        {result.unmarked}
        {'\n'}Tham dự {rate(result.attendanceRate)} · Hoàn thành{' '}
        {rate(result.completionRate)}
      </Text>
    );
  };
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
      {scanId !== null && (
        <Modal visible onRequestClose={clearPreparation}>
          <CameraView
            style={{ flex: 1 }}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onMountError={() => {
              clearPreparation();
              Alert.alert(
                'Không mở được camera',
                'Bạn vẫn có thể điểm danh bằng GPS.',
              );
            }}
            onBarcodeScanned={({ data }) => {
              if (scanned.current || AppState.currentState !== 'active') return;
              scanned.current = true;
              setScanId(null);
              void handleCheckIn(scanId, data);
            }}
          />
          {!!gps && <Text>{gps}</Text>}
          <TouchableOpacity style={styles.button} onPress={clearPreparation}>
            <Text style={styles.buttonText}>Hủy quét QR</Text>
          </TouchableOpacity>
        </Modal>
      )}
      <FlatList
        data={visible}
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
        ListFooterComponent={
          more && !selected ? (
            <TouchableOpacity
              style={styles.button}
              onPress={nextPage}
              disabled={paging}
            >
              <Text style={styles.buttonText}>
                {paging ? 'Đang tải…' : 'Xem thêm'}
              </Text>
            </TouchableOpacity>
          ) : null
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.headerTitle}>Điểm danh</Text>

            {readNotices && (
              <TouchableOpacity onPress={() => showInbox(!inbox)}>
                <Text style={{ paddingVertical: 10, color: colors.primary }}>
                  Thông báo · {notices.filter((n) => !n.read).length} chưa đọc{' '}
                  {noticeError ? '· Chưa đồng bộ' : ''}
                </Text>
              </TouchableOpacity>
            )}
            {inbox &&
              notices.map((n) => (
                <TouchableOpacity
                  key={n.session.id}
                  onPress={async () => {
                    setSelected(n.session);
                    setExpanded(n.session.id);
                    showInbox(false);
                    setGps('');
                    if (!user?.permissions.includes('notice.ack')) return;
                    try {
                      await httpClient.patch(
                        '/v2/attendance-sessions/notices/' + n.session.id,
                        { version: n.version },
                      );
                      setNotices((old) =>
                        old.map((row) =>
                          row.session.id === n.session.id &&
                          row.version === n.version
                            ? { ...row, read: true }
                            : row,
                        ),
                      );
                    } catch {
                      Alert.alert('Chưa đánh dấu đã đọc');
                    }
                  }}
                >
                  <Text
                    style={{
                      paddingVertical: 8,
                      fontWeight: n.read ? '400' : '700',
                    }}
                  >
                    {
                      {
                        new: 'Phiên mới',
                        soon: 'Sắp mở',
                        changed: 'Đổi lịch',
                        cancelled: 'Đã hủy',
                        review: 'Kết quả duyệt',
                        correction: 'Hiệu chỉnh',
                      }[n.kind]
                    }{' '}
                    · {n.session.title} ·{' '}
                    {new Date(n.session.openAt).toLocaleString('vi-VN')} ·{' '}
                    {getParticipantSessionStatusLabel(
                      getParticipantSessionStatus(n.session),
                    )}
                  </Text>
                </TouchableOpacity>
              ))}
            {selected && (
              <TouchableOpacity
                onPress={() => {
                  setSelected(null);
                  setExpanded(null);
                }}
              >
                <Text>‹ Quay lại danh sách</Text>
              </TouchableOpacity>
            )}
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                gap: 12,
                marginTop: 14,
              }}
            >
              {(['current', 'day', 'week', 'history', 'report'] as const).map(
                (tab, i) => (
                  <TouchableOpacity
                    key={tab}
                    accessibilityState={{ selected: mode === tab }}
                    onPress={() => {
                      setSelected(null);
                      setMode(tab);
                      setDay(new Date(serverNow()));
                    }}
                  >
                    <Text
                      style={{
                        color: mode === tab ? colors.primary : '#526178',
                        fontWeight: '700',
                        paddingVertical: 8,
                      }}
                    >
                      {['Đang mở', 'Ngày', 'Tuần', 'Lịch sử', 'Thống kê'][i]}
                    </Text>
                  </TouchableOpacity>
                ),
              )}
            </View>
            {mode === 'report' && !selected && (
              <View style={{ gap: 10 }}>
                <Text>{network}</Text>
                <TextInput
                  placeholder="Từ ngày YYYY-MM-DD"
                  value={fromInput}
                  onChangeText={setFromInput}
                />
                <TextInput
                  placeholder="Đến hết YYYY-MM-DD"
                  value={untilInput}
                  onChangeText={setUntilInput}
                />
                <TouchableOpacity
                  onPress={() => {
                    const start = new Date(fromInput + 'T00:00:00'),
                      end = new Date(untilInput + 'T00:00:00');
                    if (
                      (fromInput && !Number.isFinite(+start)) ||
                      (untilInput && !Number.isFinite(+end)) ||
                      start > end
                    ) {
                      Alert.alert('Khoảng ngày không hợp lệ');
                      return;
                    }
                    end.setDate(end.getDate() + 1);
                    setRange({
                      from: fromInput ? start.toISOString() : undefined,
                      until: untilInput ? end.toISOString() : undefined,
                    });
                  }}
                >
                  <Text style={{ color: colors.primary }}>
                    Áp dụng khoảng ngày
                  </Text>
                </TouchableOpacity>
                <View
                  style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}
                >
                  {[
                    '',
                    'present',
                    'late',
                    'absent',
                    'excused',
                    'pending',
                    'unmarked',
                  ].map((value, i) => (
                    <TouchableOpacity
                      key={value}
                      onPress={() => setFilter(value)}
                    >
                      <Text
                        style={{
                          fontWeight: filter === value ? 'bold' : 'normal',
                        }}
                      >
                        {
                          [
                            'Tất cả',
                            'Có mặt',
                            'Muộn',
                            'Vắng',
                            'Có phép',
                            'Chờ duyệt',
                            'Chưa điểm danh',
                          ][i]
                        }
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {reportReady && (
                  <>
                    {totals(false)}
                    {totals(true)}
                  </>
                )}
              </View>
            )}
            {(mode === 'day' || mode === 'week') && (
              <View
                style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}
              >
                {[-1, 0, 1].map((n) => (
                  <TouchableOpacity
                    key={n}
                    onPress={() => {
                      const d = new Date(day);
                      d.setDate(d.getDate() + n * (mode === 'week' ? 7 : 1));
                      setDay(n ? d : new Date(serverNow()));
                    }}
                  >
                    <Text style={{ paddingVertical: 10, fontWeight: '600' }}>
                      {n < 0
                        ? '‹ Trước'
                        : n > 0
                          ? 'Sau ›'
                          : (mode === 'week' ? 'Tuần của ' : '') +
                            day.toLocaleDateString('vi-VN')}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Text style={styles.emptyIconText}>{listError ? '!' : '✓'}</Text>
            </View>

            <Text style={styles.emptyTitle}>
              {listError ? 'Chưa tải được dữ liệu' : 'Không có phiên điểm danh'}
            </Text>

            <Text style={styles.emptyText}>
              {listError || 'Hiện tại bạn chưa tham gia phiên điểm danh nào.'}
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const status = getParticipantSessionStatus(item);
          const isCheckInAllowed = !!checkIn && canCheckIn(status, item.status);
          const retryReview = status === 'review' && isCheckInAllowed;
          const step =
            followUp?.id === item.id && isCheckInAllowed ? followUp : null;
          const isCheckingIn = checkingInId === item.id;
          const statusStyle = getStatusStyle(status);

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

              <Text style={styles.headerSubtitle}>
                {new Date(item.openAt).toLocaleDateString('vi-VN')}{' '}
                {item.myAttendance.checkedInAt
                  ? ' · Ghi nhận ' +
                    new Date(item.myAttendance.checkedInAt).toLocaleString(
                      'vi-VN',
                    )
                  : status === 'closed'
                    ? ' · Vắng'
                    : ''}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setGps('');
                  if (!busy.current)
                    setExpanded(expanded === item.id ? null : item.id);
                }}
              >
                <Text
                  style={{
                    paddingVertical: 10,
                    color: colors.primary,
                    fontWeight: '600',
                  }}
                >
                  {expanded === item.id ? 'Thu gọn' : 'Chi tiết phiên'}
                </Text>
              </TouchableOpacity>
              {expanded === item.id && (
                <View style={{ gap: 8 }}>
                  <Text>
                    {new Date(item.openAt).toLocaleString('vi-VN')} –{' '}
                    {new Date(item.closeAt).toLocaleString('vi-VN')}
                  </Text>
                  <Text>
                    {status === 'review'
                      ? 'Chờ xác nhận trực tiếp với giảng viên.'
                      : status === 'closed'
                        ? 'Vắng mặt. Liên hệ người tổ chức nếu cần hiệu chỉnh.'
                        : getParticipantSessionStatusLabel(status)}
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      if (busy.current) return;
                      const share = prefetchEnabled && isCheckInAllowed;
                      if (share) attendanceApi.openSession(item.id, 'detail');
                      void showGps(item.id, true, share);
                    }}
                  >
                    <Text style={{ color: colors.primary }}>
                      Kiểm tra chất lượng GPS
                    </Text>
                  </TouchableOpacity>
                  <Text>
                    {network} · {permission}
                  </Text>
                  <Text>
                    {registration?.error ??
                      (registration?.device
                        ? registration.device.id === null
                          ? 'Đang dùng máy mượn'
                          : 'Đã đăng ký thiết bị'
                        : 'Đang đăng ký thiết bị…')}
                  </Text>
                  {registration?.error && (
                    <TouchableOpacity onPress={retryRegistration}>
                      <Text>Thử đăng ký lại</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity onPress={() => void Linking.openSettings()}>
                    <Text style={{ color: colors.primary }}>
                      Mở cài đặt ứng dụng
                    </Text>
                  </TouchableOpacity>
                  {!!gps && <Text>{gps}</Text>}
                </View>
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

              {target === item.id && expanded !== item.id && !!gps && (
                <Text style={styles.reviewHint}>{gps}</Text>
              )}
              {isCheckInAllowed && locationGranted === false && (
                <Text style={styles.reviewHint}>{permission}</Text>
              )}
              {step && <Text style={styles.reviewHint}>{step.message}</Text>}
              {Platform.OS === 'android' &&
                isCheckInAllowed &&
                locationGranted !== false &&
                (!step || step.scan) && (
                  <TouchableOpacity
                    style={{ paddingVertical: 12 }}
                    disabled={checkingInId !== null}
                    onPress={() => void openCamera(item.id)}
                  >
                    <Text
                      style={{
                        textAlign: 'center',
                        fontWeight: '700',
                        color: colors.primary,
                      }}
                    >
                      Quét QR và điểm danh
                    </Text>
                  </TouchableOpacity>
                )}
              {step && !retryReview && (
                <TouchableOpacity
                  disabled={checkingInId !== null}
                  onPress={() => {
                    const version = generation.current;
                    Alert.alert(
                      'Xác nhận tại buổi điểm danh',
                      'Chỉ gửi khi không thể tự điểm danh và bạn đang gặp giảng viên. Giảng viên sẽ kiểm tra mã của bạn trước khi xác nhận.',
                      [
                        { text: 'Hủy', style: 'cancel' },
                        {
                          text: 'Gửi yêu cầu',
                          onPress: () => {
                            if (version === generation.current)
                              void handleCheckIn(item.id, undefined, true);
                          },
                        },
                      ],
                    );
                  }}
                >
                  <Text style={{ color: colors.primary, paddingVertical: 12 }}>
                    {step.scan
                      ? 'Không quét được QR? Gặp giảng viên'
                      : 'Yêu cầu giảng viên xác nhận trực tiếp'}
                  </Text>
                </TouchableOpacity>
              )}
              {status === 'review' && (
                <Text style={styles.reviewHint}>
                  {retryReview
                    ? 'Hãy gặp giảng viên để xác nhận. Bạn vẫn có thể thử lại bằng GPS hoặc QR.'
                    : 'Chờ giảng viên xác nhận trực tiếp. Kéo xuống để cập nhật.'}
                </Text>
              )}
              <TouchableOpacity
                activeOpacity={0.8}
                style={[
                  styles.button,
                  (!isCheckInAllowed || isCheckingIn) && styles.buttonDisabled,
                ]}
                disabled={!isCheckInAllowed || checkingInId !== null}
                onPress={() => handleCheckIn(item.id)}
              >
                {isCheckingIn ? (
                  <>
                    <ActivityIndicator color="#FFFFFF" />

                    <Text style={styles.buttonText}>Đang điểm danh...</Text>
                  </>
                ) : (
                  <Text style={styles.buttonText}>
                    {isCheckInAllowed && locationGranted === false
                      ? 'Cấp quyền vị trí'
                      : retryReview || step
                        ? 'Thử lại bằng GPS'
                        : getCheckInButtonLabel(status)}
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

  reviewHint: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 12,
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
    paddingTop: 20,
    paddingBottom: 32,
    flexGrow: 1,
  },

  header: {
    marginBottom: 20,
    paddingHorizontal: 2,
  },

  headerTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
  },

  headerSubtitle: {
    marginTop: 5,
    fontSize: 14,
    color: colors.textSecondary,
  },

  card: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,

    shadowColor: '#000000',
    shadowOffset: {
      width: 0,
      height: 3,
    },
    shadowOpacity: 0.07,
    shadowRadius: 8,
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
