import { useEffect, useState } from 'react';
import {
  MdClose,
  MdLockClock,
  MdCancel,
  MdDeleteForever,
  MdFileDownload,
  MdMoreVert,
  MdQrCode2,
  MdSearch,
} from 'react-icons/md';
import { useNavigate, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';

import { ApiError } from '@gps-attendance/shared';
import type {
  AttendanceParticipantResponse,
  AttendanceAttemptDto,
  AttendanceHistoryEventDto,
  AttendanceReviewReason,
  AttendanceSessionDetailResponse,
  AttendanceStatus,
} from '@gps-attendance/shared';

import { attendanceSessionsApi } from '../api/attendance-sessions.api';
import { deviceTrustApi } from '../api/device-trust.api';
import { SectionDevicesPanel } from '../components/SectionDevicesPanel';
import { toast } from 'react-toastify';
import { ConfirmModal } from '../components/ConfirmModal';
import { AttendanceStatusOverrideDialog } from '../components/attendance-records/AttendanceStatusOverrideDialog';
import { Pagination } from '../components/Pagination';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { EmptyState } from '../components/EmptyState';
import { ErrorFallback } from '../components/ErrorFallback';
import { ReasonModal } from '../components/ReasonModal';
import { SessionStatisticsTab } from '../components/sessions/SessionStatisticsTab';
import { useAuth } from '../hooks/useAuth';
import { ROUTE_PATHS } from '../routes/paths';
import { exportSessionRecordsToExcel } from '../utils/export-session-records-to-excel';
import {
  formatAdminAttendanceReason,
  groupAttemptsByStudent,
} from '../utils/attendance-sessions/attendance-reason-labels';

const PARTICIPANTS_PAGE_SIZE = 10;
const ATTEMPTS_PAGE_SIZE = 10;

const reviewReasonLabels: Record<AttendanceReviewReason, string> = {
  OUTSIDE_GEOFENCE: 'Ngoài vùng địa lý',
  GPS_INACCURATE: 'GPS không đủ chính xác',
  MOCK_LOCATION: 'Có dấu hiệu mock GPS',
  DEVICE_ISSUE: 'Vấn đề thiết bị',
  OTHER: 'Lý do khác',
};
const reviewReasonOptions = Object.entries(reviewReasonLabels).map(
  ([value, label]) => ({ value, label }),
);
const isAttendanceReviewReason = (
  value: string | undefined,
): value is AttendanceReviewReason =>
  value !== undefined &&
  Object.prototype.hasOwnProperty.call(reviewReasonLabels, value);

const auditEventLabels: Record<string, string> = {
  SESSION_CREATED: 'Tạo phiên',
  SESSION_ASSIGNED: 'Gán sinh viên',
  CHECK_IN_ATTEMPT: 'Nỗ lực điểm danh',
  GPS_VALIDATED: 'GPS hợp lệ',
  GPS_REVIEW: 'GPS cần xem xét',
  GPS_REJECTED: 'GPS bị từ chối',
  DEVICE_REJECTED: 'Thiết bị bị từ chối',
  ATTEMPT_REJECTED: 'Từ chối do giới hạn lượt thử',
  ATTEMPT_INCOMPLETE: 'Lượt thử chưa hoàn tất xử lý',
  REVIEW_DECISION: 'Quyết định giảng viên',
  RECORD_UPDATED: 'Cập nhật bản ghi',
};

const formatReason = (reason: string) => formatAdminAttendanceReason(reason);

const formatServerTimestamp = (iso: string) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';

  return `${value('hour')}:${value('minute')}:${value('second')} ${value('day')}/${value('month')}/${value('year')} UTC+7`;
};

const formatSessionDate = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(iso));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const getBleEvidenceSummary = (metadata?: Record<string, unknown> | null) => {
  const ble = metadata?.ble;
  if (!isRecord(ble)) return null;

  const statusLabels: Record<string, string> = {
    DISABLED: 'Tắt',
    NOT_DETECTED: 'Không phát hiện',
    UNAVAILABLE: 'Không khả dụng',
    UNCONFIGURED: 'Chưa cấu hình tầng',
    INVALID: 'Không hợp lệ',
    PASS: 'Đạt',
  };
  const details = [
    typeof ble.rssi === 'number' ? `RSSI TB ${ble.rssi} dBm` : null,
    typeof ble.rssiThreshold === 'number'
      ? `ngưỡng ${ble.rssiThreshold} dBm`
      : null,
    typeof ble.detectedFloor === 'number' &&
    typeof ble.expectedFloor === 'number'
      ? `tầng ${ble.detectedFloor}/${ble.expectedFloor}`
      : null,
  ].filter((detail): detail is string => detail !== null);

  return {
    label:
      typeof ble.status === 'string'
        ? (statusLabels[ble.status] ?? ble.status)
        : 'Chưa có dữ liệu',
    details: details.join(' · '),
    reason: typeof ble.reason === 'string' ? formatReason(ble.reason) : null,
  };
};

const normalizeSessionDetail = (
  data: AttendanceSessionDetailResponse,
): AttendanceSessionDetailResponse => ({
  ...data,
  participants: Array.isArray(data.participants) ? data.participants : [],
  attempts: Array.isArray(data.attempts) ? data.attempts : [],
});

const SessionDetailPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [session, setSession] =
    useState<AttendanceSessionDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [reviewSubmittingId, setReviewSubmittingId] = useState<number | null>(
    null,
  );
  const [reviewAction, setReviewAction] = useState<{
    attemptId: number;
    decision: 'APPROVED' | 'REJECTED';
  } | null>(null);
  const [deviceUpdatingId, setDeviceUpdatingId] = useState<number | null>(null);
  const [statusOverrideParticipant, setStatusOverrideParticipant] =
    useState<AttendanceParticipantResponse | null>(null);
  const [isStatusOverrideSubmitting, setIsStatusOverrideSubmitting] =
    useState(false);
  const [activeTab, setActiveTab] = useState<
    'participants' | 'attempts' | 'timeline' | 'statistics'
  >('participants');
  const [attemptsViewMode, setAttemptsViewMode] = useState<'grouped' | 'flat'>(
    'grouped',
  );
  const [bulkReviewFilter, setBulkReviewFilter] = useState<
    'ALL' | 'NEAR_LECTURER' | 'INDOOR_QR_VERIFIED'
  >('ALL');
  const [bulkReviewSubmitting, setBulkReviewSubmitting] = useState(false);
  const [confirmBulkDecision, setConfirmBulkDecision] = useState<
    'APPROVED' | 'REJECTED' | null
  >(null);
  const [participantSearch, setParticipantSearch] = useState('');
  const [participantStatusFilter, setParticipantStatusFilter] = useState<
    'all' | 'present' | 'absent' | 'issues'
  >('all');
  const [reconciliationAttempt, setReconciliationAttempt] =
    useState<AttendanceAttemptDto | null>(null);
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);
  const [showDynamicQr, setShowDynamicQr] = useState(false);
  const [dynamicQr, setDynamicQr] = useState<{
    token: string;
    expiresAt: string;
  } | null>(null);
  const [dynamicQrError, setDynamicQrError] = useState<string | null>(null);
  const [dynamicQrLoading, setDynamicQrLoading] = useState(false);
  const [qrClock, setQrClock] = useState(Date.now());

  // Pagination states
  const [participantPage, setParticipantPage] = useState(1);
  const [attemptPage, setAttemptPage] = useState(1);

  // Modal states
  const [modalState, setModalState] = useState<{
    isOpen: boolean;
    type: 'close' | 'cancel' | 'delete';
    isSubmitting: boolean;
  }>({
    isOpen: false,
    type: 'close',
    isSubmitting: false,
  });

  const loadSession = async () => {
    const sessionId = Number(id);

    if (!id || !Number.isInteger(sessionId) || sessionId <= 0) {
      setError('Mã phiên điểm danh không hợp lệ hoặc không tìm thấy.');
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);
      setError(null);
      const data = await attendanceSessionsApi.getDetail(sessionId, true);
      setSession(normalizeSessionDetail(data));
    } catch (loadError: unknown) {
      setError(
        loadError instanceof ApiError && loadError.status === 403
          ? 'Bạn không có quyền truy cập phiên này. Hãy kiểm tra tài khoản đã được phân công vào lớp học phần.'
          : loadError instanceof Error
            ? loadError.message
            : 'Không thể tải thông tin phiên điểm danh. Vui lòng thử lại.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  const dynamicQrSessionId = session?.id;
  const dynamicQrSessionStatus = session?.status;

  useEffect(() => {
    loadSession();
  }, [id]);

  useEffect(() => {
    if (
      !showDynamicQr ||
      dynamicQrSessionId === undefined ||
      dynamicQrSessionStatus !== 'open'
    ) {
      return;
    }

    let active = true;
    let refreshTimeout: number | undefined;
    const refresh = async () => {
      try {
        const result =
          await attendanceSessionsApi.getDynamicQr(dynamicQrSessionId);
        if (!active) return;
        setDynamicQr(result);
        setDynamicQrError(null);
        refreshTimeout = window.setTimeout(
          () => void refresh(),
          Math.max(100, Date.parse(result.expiresAt) - Date.now() + 100),
        );
      } catch (unknownError) {
        if (!active) return;
        setDynamicQrError(
          unknownError instanceof Error
            ? unknownError.message
            : 'Không thể tải mã QR động.',
        );
        refreshTimeout = window.setTimeout(() => void refresh(), 5_000);
      } finally {
        if (active) setDynamicQrLoading(false);
      }
    };

    void refresh();
    return () => {
      active = false;
      if (refreshTimeout !== undefined) window.clearTimeout(refreshTimeout);
    };
  }, [dynamicQrSessionId, dynamicQrSessionStatus, showDynamicQr]);

  useEffect(() => {
    if (!dynamicQr) return;
    const clockInterval = window.setInterval(() => setQrClock(Date.now()), 500);
    return () => window.clearInterval(clockInterval);
  }, [dynamicQr]);

  useEffect(() => {
    const sessionId = session?.id;
    const isOpen = session?.status === 'open';
    if (sessionId === undefined || !isOpen) return;

    let active = true;
    let polling = false;
    let etag: string | null = null;
    const pollLiveSnapshot = async () => {
      if (polling || document.visibilityState !== 'visible') return;
      polling = true;
      try {
        const result = await attendanceSessionsApi.getLiveSnapshot(
          sessionId,
          etag,
        );
        if (!active) return;
        etag = result.etag ?? etag;
        if (result.notModified || !result.data) {
          setRefreshError(null);
          return;
        }
        const snapshot = result.data;

        const recordsByUser = new Map(
          snapshot.records.map((record) => [record.userId, record]),
        );
        setSession((current) =>
          current?.id === sessionId
            ? {
                ...current,
                status: snapshot.sessionStatus,
                participants: current.participants.map((participant) => {
                  const record = recordsByUser.get(participant.user.id);
                  return record
                    ? {
                        ...participant,
                        status: record.status,
                        checkedInAt: record.checkedInAt,
                        updatedAt: record.updatedAt,
                      }
                    : participant;
                }),
              }
            : current,
        );
        setRefreshError(null);
      } catch {
        if (active) {
          setRefreshError(
            'Không thể tự động cập nhật trạng thái điểm danh. Vui lòng thử lại.',
          );
        }
      } finally {
        polling = false;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void pollLiveSnapshot();
      }
    };
    const intervalId = window.setInterval(pollLiveSnapshot, 5_000);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [session?.id, session?.status]);

  const handleBulkReview = async (decision: 'APPROVED' | 'REJECTED') => {
    if (!session || bulkReviewSubmitting) return;
    const pendingReviews = (session.attempts ?? []).filter(
      (attempt) =>
        attempt.result === 'REVIEW' &&
        !attempt.reviewedAt &&
        (bulkReviewFilter === 'ALL' ||
          (Array.isArray(attempt.reasons) &&
            attempt.reasons.includes(bulkReviewFilter))),
    );
    if (pendingReviews.length === 0) {
      setConfirmBulkDecision(null);
      return;
    }

    setBulkReviewSubmitting(true);
    let succeeded = 0;
    let failed = 0;
    const note =
      decision === 'APPROVED'
        ? `Duyệt hàng loạt (${bulkReviewFilter})`
        : `Từ chối hàng loạt (${bulkReviewFilter})`;
    const chunkSize = 4;

    try {
      for (let i = 0; i < pendingReviews.length; i += chunkSize) {
        const chunk = pendingReviews.slice(i, i + chunkSize);
        const results = await Promise.allSettled(
          chunk.map((attempt) =>
            attendanceSessionsApi.reviewAttempt(
              session.id,
              attempt.id,
              decision,
              note,
              'OTHER',
            ),
          ),
        );
        for (const result of results) {
          if (result.status === 'fulfilled') succeeded += 1;
          else failed += 1;
        }
      }
      await reload(true);
      if (failed === 0) {
        toast.success(
          `Đã ${decision === 'APPROVED' ? 'duyệt' : 'từ chối'} ${succeeded} lượt REVIEW.`,
        );
      } else {
        toast.warning(
          `Hoàn tất ${succeeded}/${pendingReviews.length} lượt; ${failed} lượt thất bại.`,
        );
      }
    } finally {
      setBulkReviewSubmitting(false);
      setConfirmBulkDecision(null);
    }
  };

  const handleReviewAttempt = async (
    attemptId: number,
    decision: 'APPROVED' | 'REJECTED',
    note: string,
    reviewReason?: AttendanceReviewReason,
  ): Promise<boolean> => {
    if (!session || reviewSubmittingId !== null) return false;

    try {
      setReviewSubmittingId(attemptId);
      await attendanceSessionsApi.reviewAttempt(
        session.id,
        attemptId,
        decision,
        note,
        reviewReason,
      );
      const updated = normalizeSessionDetail(
        await attendanceSessionsApi.getDetail(session.id),
      );
      setSession(updated);
      return true;
    } catch (reviewError) {
      console.error('Không thể xử lý lượt điểm danh:', reviewError);
      toast.error(
        'Không thể lưu quyết định. Vui lòng tải lại phiên và thử lại.',
      );
      return false;
    } finally {
      setReviewSubmittingId(null);
    }
  };

  const handleDeviceTrust = async (
    registeredDeviceId: number,
    trustStatus: 'TRUSTED' | 'BLOCKED',
  ) => {
    const note = window.prompt(
      trustStatus === 'TRUSTED'
        ? 'Lý do miễn attestation một lượt trong phiên hiện tại (bắt buộc, tối thiểu 3 ký tự):'
        : 'Ghi chú lý do chặn thiết bị:',
      '',
    );
    if (note === null) return;
    if (trustStatus === 'TRUSTED' && note.trim().length < 5) {
      window.alert('Vui lòng nhập lý do tối thiểu 5 ký tự.');
      return;
    }
    try {
      setDeviceUpdatingId(registeredDeviceId);
      if (session?.courseSectionId) {
        await deviceTrustApi.updateSectionDeviceTrust(
          session.courseSectionId,
          registeredDeviceId,
          trustStatus,
          note.trim() || undefined,
          trustStatus === 'TRUSTED' ? Number(id) : undefined,
        );
      } else if (user?.role === 'admin') {
        await attendanceSessionsApi.updateDeviceTrust(
          registeredDeviceId,
          trustStatus,
          note.trim() || undefined,
          trustStatus === 'TRUSTED' ? Number(id) : undefined,
        );
      } else {
        toast.error('Chỉ Admin có thể quản lý thiết bị ngoài lớp học phần.');
        return;
      }
      setSession(
        normalizeSessionDetail(
          await attendanceSessionsApi.getDetail(Number(id)),
        ),
      );
    } catch (trustError) {
      console.error('Không cập nhật được device trust:', trustError);
      window.alert('Không cập nhật được trạng thái thiết bị.');
    } finally {
      setDeviceUpdatingId(null);
    }
  };

  const handleResetDevice = async (
    registeredDeviceId: number,
    userCode: string,
  ) => {
    const note = window.prompt(
      `Xác nhận gỡ thiết bị cũ cho sinh viên (${userCode}) để sinh viên liên kết điện thoại mới? Nhập lý do tối thiểu 5 ký tự:`,
      'Sinh viên đổi điện thoại',
    );
    if (note === null) return;
    if (note.trim().length < 5) {
      toast.error('Lý do cần có ít nhất 5 ký tự.');
      return;
    }
    try {
      setDeviceUpdatingId(registeredDeviceId);
      if (session?.courseSectionId) {
        await deviceTrustApi.resetSectionDevice(
          session.courseSectionId,
          registeredDeviceId,
          note.trim(),
        );
      } else if (user?.role === 'admin') {
        await deviceTrustApi.resetDevice(registeredDeviceId, note.trim());
      } else {
        toast.error('Chỉ Admin có thể quản lý thiết bị ngoài lớp học phần.');
        return;
      }
      toast.success(
        `Đã gỡ thiết bị cũ cho sinh viên (${userCode}). Sinh viên có thể dùng điện thoại mới điểm danh lại ngay!`,
      );
      setSession(
        normalizeSessionDetail(
          await attendanceSessionsApi.getDetail(Number(id)),
        ),
      );
    } catch (err) {
      console.error('Lỗi khi đặt lại thiết bị:', err);
      toast.error('Không thể đặt lại thiết bị cho sinh viên.');
    } finally {
      setDeviceUpdatingId(null);
    }
  };

  const handleConfirmAction = async () => {
    if (!session) return;

    try {
      setModalState((prev) => ({ ...prev, isSubmitting: true }));
      if (modalState.type === 'close') {
        const updated = await attendanceSessionsApi.close(session.id);
        setSession((prev) =>
          prev
            ? {
                ...prev,
                ...updated,
                status: 'closed',
              }
            : null,
        );
        setModalState({ isOpen: false, type: 'close', isSubmitting: false });
      } else if (modalState.type === 'delete') {
        await attendanceSessionsApi.remove(session.id);
        navigate('/dashboard', { replace: true });
      } else if (modalState.type === 'cancel') {
        const updated = await attendanceSessionsApi.cancel(session.id);
        setSession((prev) =>
          prev ? { ...prev, ...updated, status: 'cancelled' } : null,
        );
        setModalState({ isOpen: false, type: 'cancel', isSubmitting: false });
      }
    } catch (err) {
      console.error('Lỗi khi thực hiện thao tác:', err);
      setModalState((prev) => ({ ...prev, isSubmitting: false }));
    }
  };

  const handleStatusOverride = async (
    status: AttendanceStatus,
    reason: string,
  ) => {
    if (!session || !statusOverrideParticipant || isStatusOverrideSubmitting) {
      return;
    }

    setIsStatusOverrideSubmitting(true);
    try {
      await attendanceSessionsApi.overrideRecordStatus(
        session.id,
        statusOverrideParticipant.user.id,
        status,
        reason,
      );
      const updated = normalizeSessionDetail(
        await attendanceSessionsApi.getDetail(session.id, true),
      );
      setSession(updated);
      setStatusOverrideParticipant(null);
      toast.success('Đã cập nhật trạng thái và ghi nhật ký kiểm toán.');
    } catch (error) {
      console.error('Không thể cập nhật trạng thái điểm danh:', error);
      toast.error(
        'Không thể cập nhật trạng thái. Vui lòng tải lại và thử lại.',
      );
    } finally {
      setIsStatusOverrideSubmitting(false);
    }
  };

  const handleExportExcel = () => {
    if (!session) return;
    try {
      exportSessionRecordsToExcel(session);
      toast.success('Đã xuất báo cáo Excel.');
    } catch (error) {
      console.error('Không thể xuất báo cáo Excel:', error);
      toast.error('Không thể xuất báo cáo Excel.');
    }
  };

  if (isLoading) {
    return (
      <div className="h-full min-h-0 overflow-y-auto bg-slate-50 p-4 md:p-6">
        <LoadingSkeleton type="detail" />
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="flex h-full min-h-0 items-center justify-center overflow-y-auto bg-slate-50 p-4 md:p-8">
        <div className="w-full max-w-lg">
          <ErrorFallback
            title="Lỗi tải phiên điểm danh"
            message={error ?? 'Không tìm thấy dữ liệu phiên điểm danh này.'}
            onRetry={loadSession}
            onBack={() => navigate(ROUTE_PATHS.attendanceSessions)}
          />
        </div>
      </div>
    );
  }

  const statusStyles = {
    open: 'bg-emerald-100 text-emerald-700',
    pending: 'bg-amber-100 text-amber-700',
    closed: 'bg-slate-100 text-slate-600',
    cancelled: 'bg-rose-100 text-rose-700',
  };

  const statusLabels = {
    open: '🟢 Đang diễn ra',
    pending: '⏳ Sắp diễn ra',
    closed: '⚫ Đã kết thúc',
    cancelled: '⛔ Đã hủy',
  };

  const participants = Array.isArray(session.participants)
    ? session.participants
    : [];
  const attemptsList = session.attempts ?? [];
  const historyEvents = session.historyEvents ?? [];
  const canDeleteSession = user?.role === 'admin' || user?.role === 'organizer';

  const studentAttemptMap = new Map<string, (typeof attemptsList)[0]>();
  const attemptCountByStudent = new Map<string, number>();
  for (const attempt of attemptsList) {
    if (!studentAttemptMap.has(attempt.userCode)) {
      studentAttemptMap.set(attempt.userCode, attempt);
    }
    attemptCountByStudent.set(
      attempt.userCode,
      (attemptCountByStudent.get(attempt.userCode) ?? 0) + 1,
    );
  }
  const getParticipantCategory = (participant: AttendanceParticipantResponse) => {
    const attempt = studentAttemptMap.get(participant.user.code);
    if (
      attempt?.result === 'REVIEW' ||
      (participant.status !== 'present' && attempt?.result === 'REJECTED')
    ) {
      return 'issues';
    }
    return participant.status === 'absent' ? 'absent' : 'present';
  };
  const participantCounts = {
    all: participants.length,
    present: participants.filter(
      (participant) => getParticipantCategory(participant) === 'present',
    ).length,
    absent: participants.filter(
      (participant) => getParticipantCategory(participant) === 'absent',
    ).length,
    issues: participants.filter(
      (participant) => getParticipantCategory(participant) === 'issues',
    ).length,
  };
  const normalizedParticipantSearch = participantSearch
    .trim()
    .toLocaleLowerCase('vi');
  const filteredParticipants = participants.filter((participant) => {
    const matchesStatus =
      participantStatusFilter === 'all' ||
      getParticipantCategory(participant) === participantStatusFilter;
    const matchesSearch =
      !normalizedParticipantSearch ||
      [participant.user.fullname, participant.user.code]
        .some((value) =>
          value.toLocaleLowerCase('vi').includes(normalizedParticipantSearch),
        );
    return matchesStatus && matchesSearch;
  });
  const totalParticipantPages = Math.ceil(
    filteredParticipants.length / PARTICIPANTS_PAGE_SIZE,
  );
  const safeParticipantPage = Math.min(
    participantPage,
    Math.max(totalParticipantPages, 1),
  );
  const pagedParticipants = filteredParticipants.slice(
    (safeParticipantPage - 1) * PARTICIPANTS_PAGE_SIZE,
    safeParticipantPage * PARTICIPANTS_PAGE_SIZE,
  );

  const totalAttemptPages = Math.ceil(attemptsList.length / ATTEMPTS_PAGE_SIZE);
  const safeAttemptPage = Math.min(attemptPage, Math.max(totalAttemptPages, 1));
  const pagedAttempts = attemptsList.slice(
    (safeAttemptPage - 1) * ATTEMPTS_PAGE_SIZE,
    safeAttemptPage * ATTEMPTS_PAGE_SIZE,
  );
  // Gom nhóm các attempt theo (sessionId, userCode) để giảng viên đối chiếu trạng thái cuối AttendanceRecord với toàn bộ lịch sử thử.
  const groupedAttemptsByStudent = groupAttemptsByStudent(
    session.id,
    attemptsList,
    participants,
  );
  const attemptsById = new Map(attemptsList.map((attempt) => [attempt.id, attempt]));
  const timelineItems: Array<{
    key: string;
    event: AttendanceHistoryEventDto | null;
    title: string;
    timestamp: string;
    actorName: string | null;
    groupedCount: number;
  }> = [];
  const groupedTimelineItems = new Map<
    string,
    (typeof timelineItems)[number]
  >();

  for (const event of historyEvents) {
    const attempt = event.attemptId
      ? attemptsById.get(event.attemptId)
      : undefined;
    const timestamp =
      attempt && event.eventType !== 'REVIEW_DECISION'
        ? attempt.serverTimestamp
        : event.createdAt;
    if (
      event.eventType === 'SESSION_CREATED' ||
      event.eventType === 'SESSION_ASSIGNED'
    ) {
      const key = [
        event.eventType,
        event.sessionId,
        event.actorName ?? '',
        event.createdAt,
      ].join(':');
      const existing = groupedTimelineItems.get(key);
      if (existing) {
        existing.groupedCount += 1;
      } else {
        const item = {
          key,
          event,
          title: auditEventLabels[event.eventType] ?? event.eventType,
          timestamp,
          actorName: event.actorName,
          groupedCount: 1,
        };
        groupedTimelineItems.set(key, item);
        timelineItems.push(item);
      }
      continue;
    }

    timelineItems.push({
      key: `event-${event.id}`,
      event,
      title: auditEventLabels[event.eventType] ?? event.eventType,
      timestamp,
      actorName: event.actorName,
      groupedCount: 1,
    });
  }

  if (
    !historyEvents.some((event) => event.eventType === 'SESSION_CREATED') &&
    session.createdAt
  ) {
    timelineItems.push({
      key: `session-created-${session.id}`,
      event: null,
      title: 'Tạo phiên',
      timestamp: session.createdAt,
      actorName: session.lecturerName ?? null,
      groupedCount: 1,
    });
  }
  timelineItems.sort(
    (left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp),
  );
  const getAttemptEvidenceSummary = (attempt: AttendanceAttemptDto) => {
    const ble = getBleEvidenceSummary(attempt.metadata);
    const evidence = [
      `Cách tâm ${attempt.distanceToCenter}m`,
      `Sai số ±${attempt.accuracy}m`,
    ];
    if (
      ble?.label === 'Không phát hiện' ||
      attempt.reasons.includes('BLE_NOT_DETECTED')
    ) {
      evidence.push('Thiếu BLE');
    } else if (ble && ble.label !== 'Tắt') {
      evidence.push(`BLE ${ble.label}`);
    }
    const trustStatus = attempt.deviceTrustStatus ?? 'UNVERIFIED';
    if (trustStatus !== 'TRUSTED') {
      evidence.push(`Thiết bị ${trustStatus}`);
    }
    return evidence.join(' · ');
  };

  return (
    <div className="h-full min-h-0 overflow-y-auto overflow-x-hidden bg-slate-50 p-4 md:p-6">
      <div className="mx-auto w-full min-w-0 max-w-[1600px] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Chi tiết phiên điểm danh
            </h1>
            <button
              type="button"
              onClick={() => navigate(ROUTE_PATHS.attendanceSessions)}
              className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition hover:text-emerald-700"
            >
              ← Quay lại danh sách
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {session.status === 'open' && (
              <button
                type="button"
                onClick={() => {
                  setShowDynamicQr((shown) => !shown);
                  setDynamicQr(null);
                  setDynamicQrError(null);
                  setDynamicQrLoading(!showDynamicQr);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <MdQrCode2 className="h-4 w-4" />
                {showDynamicQr ? 'Ẩn mã QR' : 'Chiếu mã QR động'}
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                aria-expanded={isActionsMenuOpen}
                aria-haspopup="menu"
                onClick={() => setIsActionsMenuOpen((open) => !open)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
              >
                <MdMoreVert className="h-4 w-4" />
                Thao tác
              </button>
              {isActionsMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full z-30 mt-1 min-w-44 rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
                >
                  {session.status === 'open' && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsActionsMenuOpen(false);
                        setModalState({
                          isOpen: true,
                          type: 'close',
                          isSubmitting: false,
                        });
                      }}
                      className="flex w-full items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-left text-xs font-semibold text-amber-800 transition hover:bg-amber-50"
                    >
                      <MdLockClock className="h-4 w-4" />
                      Đóng phiên ngay
                    </button>
                  )}
                  {(session.status === 'pending' ||
                    session.status === 'open') && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsActionsMenuOpen(false);
                        setModalState({
                          isOpen: true,
                          type: 'cancel',
                          isSubmitting: false,
                        });
                      }}
                      className="flex w-full items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-left text-xs font-semibold text-rose-700 transition hover:bg-rose-50"
                    >
                      <MdCancel className="h-4 w-4" />
                      Hủy phiên
                    </button>
                  )}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsActionsMenuOpen(false);
                      handleExportExcel();
                    }}
                    className="flex w-full items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-left text-xs font-semibold text-emerald-800 transition hover:bg-emerald-50"
                  >
                    <MdFileDownload className="h-4 w-4" />
                    Xuất Excel
                  </button>
                  {canDeleteSession && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsActionsMenuOpen(false);
                        setModalState({
                          isOpen: true,
                          type: 'delete',
                          isSubmitting: false,
                        });
                      }}
                      className="flex w-full items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-left text-xs font-semibold text-rose-700 transition hover:bg-rose-50"
                    >
                      <MdDeleteForever className="h-4 w-4" />
                      Xóa phiên…
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {showDynamicQr && session.status === 'open' && (
          <section
            aria-label="Mã QR điểm danh động"
            className="flex flex-col items-center gap-4 rounded-xl border border-indigo-200 bg-white p-5 text-center shadow-xs"
          >
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Mã QR điểm danh
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Mã tự đổi sau mỗi 30 giây. Chiếu mã này để sinh viên quét tại
                lớp.
              </p>
            </div>
            {dynamicQr && Date.parse(dynamicQr.expiresAt) > qrClock ? (
              <>
                <QRCodeSVG
                  value={dynamicQr.token}
                  size={256}
                  level="M"
                  includeMargin
                  aria-label="Mã QR động của phiên"
                />
                <p className="text-sm font-medium text-indigo-700">
                  Mã làm mới sau{' '}
                  {Math.ceil(
                    (Date.parse(dynamicQr.expiresAt) - qrClock) / 1000,
                  )}{' '}
                  giây
                </p>
              </>
            ) : (
              <div className="grid h-64 w-64 place-items-center rounded-lg bg-slate-100 text-sm text-slate-500">
                {dynamicQrLoading
                  ? 'Đang tạo mã QR...'
                  : 'Đang làm mới mã QR...'}
              </div>
            )}
            {dynamicQrError && (
              <p role="alert" className="text-sm text-rose-700">
                {dynamicQrError}
              </p>
            )}
          </section>
        )}

        {session.courseSectionId &&
          (user?.role === 'admin' || user?.role === 'organizer') && (
            <SectionDevicesPanel
              sectionId={session.courseSectionId}
              sessionId={session.id}
              sessionOpen={session.status === 'open'}
              actorRole={user.role}
            />
          )}

        {/* Section: Session Information Card */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="bg-linear-to-r from-emerald-800 to-emerald-700 px-5 py-5 text-white md:px-6">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="text-xl font-bold">
                  {formatSessionDate(session.openAt)} · Phiên #{session.id}
                </h2>
                <p className="mt-1 text-sm text-emerald-100">
                  {session.courseSection
                    ? `${session.courseSection.course.code} · ${session.courseSection.course.name} — Lớp ${session.courseSection.code}`
                    : session.title}
                  {session.lecturerName
                    ? ` · Người tạo: ${session.lecturerName}`
                    : ''}
                </p>
              </div>

              <span
                className={`w-fit rounded-full px-3 py-1 text-xs font-semibold ${statusStyles[session.status]}`}
              >
                {statusLabels[session.status]}
              </span>
            </div>
          </div>

          <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5 md:p-5">
            <div className="rounded-lg bg-slate-50 px-4 py-3">
              <p className="text-xs text-slate-500 font-medium">Thời gian mở</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {formatServerTimestamp(session.openAt)}
              </p>
            </div>

            <div className="rounded-lg bg-slate-50 px-4 py-3">
              <p className="text-xs text-slate-500 font-medium">
                Thời gian đóng
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {formatServerTimestamp(session.closeAt)}
              </p>
            </div>

            <div className="rounded-lg bg-slate-50 px-4 py-3">
              <p className="text-xs text-slate-500 font-medium">
                Bán kính điểm danh
              </p>
              <p className="mt-1 text-lg font-bold text-blue-600">
                {session.radius}m
              </p>
            </div>

            <div className="rounded-lg bg-slate-50 px-4 py-3">
              <p className="text-xs text-slate-500 font-medium">Phòng / tòa</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {session.location?.room?.code ?? '—'} /{' '}
                {session.location?.building?.code ?? 'MANUAL'}
              </p>
            </div>

            <div className="rounded-lg bg-slate-50 px-4 py-3">
              <p className="text-xs text-slate-500 font-medium">
                Tâm session (snapshot)
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-slate-900 font-mono">
                <span>{session.latitude}, {session.longitude}</span>
                <a
                  href={`https://www.google.com/maps?q=${session.latitude},${session.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-sans text-xs font-semibold text-emerald-800 underline decoration-emerald-300 underline-offset-2 hover:text-emerald-950"
                >
                  Google Maps
                </a>
              </p>
            </div>
          </div>
        </section>

        <section
          aria-label="Tóm tắt kết quả phiên"
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          {[
            {
              label: 'Sĩ số',
              value: participantCounts.all,
              detail: 'Sinh viên trong lớp',
              tone: 'text-slate-900',
            },
            {
              label: 'Có mặt',
              value: participantCounts.present,
              detail: 'Đã điểm danh / có phép',
              tone: 'text-emerald-700',
            },
            {
              label: 'Vắng',
              value: participantCounts.absent,
              detail: 'Chưa có lượt hợp lệ',
              tone: 'text-rose-700',
            },
            {
              label: 'Thất bại / Cần xem xét',
              value: participantCounts.issues,
              detail: 'Có lần thử chưa đạt / đang review',
              tone: 'text-amber-700',
            },
          ].map((item) => (
            <article
              key={item.label}
              className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs"
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {item.label}
              </p>
              <p className={`mt-1 text-2xl font-bold tabular-nums ${item.tone}`}>
                {item.value}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">{item.detail}</p>
            </article>
          ))}
        </section>

        <div
          role="tablist"
          aria-label="Nội dung chi tiết phiên điểm danh"
          className="flex flex-wrap gap-1 border-b border-slate-200"
        >
          {[
            {
              id: 'participants' as const,
              label: `Danh sách sinh viên (${participants.length})`,
            },
            {
              id: 'attempts' as const,
              label: `Nhật ký & Chống gian lận (${attemptsList.length})`,
            },
            {
              id: 'timeline' as const,
              label: `Audit timeline (${timelineItems.length})`,
            },
            {
              id: 'statistics' as const,
              label: 'Thống kê',
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
                activeTab === tab.id
                  ? 'border-emerald-700 text-emerald-800'
                  : 'border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'participants' && (
        <section
          role="tabpanel"
          className="rounded-xl border border-slate-200 bg-white shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3 md:px-6">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Danh sách sinh viên trong lớp
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Xem trạng thái điểm danh và lý do bị từ chối nếu không hợp lệ
              </p>
            </div>
            <div>
              <span className="text-xs font-medium text-slate-500">
                Sĩ số: <strong className="text-slate-800">{participants.length}</strong>
              </span>
            </div>
          </div>

          {refreshError && (
            <p
              role="alert"
              className="px-5 pt-3 text-xs text-rose-600 md:px-6 font-medium"
            >
              {refreshError}
            </p>
          )}

          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between">
            <label className="relative w-full lg:max-w-sm">
              <span className="sr-only">Tìm theo tên hoặc mã sinh viên</span>
              <MdSearch
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-400"
              />
              <input
                type="search"
                value={participantSearch}
                onChange={(event) => {
                  setParticipantSearch(event.target.value);
                  setParticipantPage(1);
                }}
                placeholder="Tìm tên hoặc MSSV…"
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
              />
            </label>
            <div
              role="tablist"
              aria-label="Lọc sinh viên theo trạng thái"
              className="flex flex-wrap gap-1.5"
            >
              {[
                { id: 'all' as const, label: 'Tất cả', count: participantCounts.all },
                { id: 'present' as const, label: 'Có mặt', count: participantCounts.present },
                { id: 'absent' as const, label: 'Vắng', count: participantCounts.absent },
                {
                  id: 'issues' as const,
                  label: 'Thất bại / Cần xem xét',
                  count: participantCounts.issues,
                },
              ].map((filter) => (
                <button
                  key={filter.id}
                  type="button"
                  role="tab"
                  aria-selected={participantStatusFilter === filter.id}
                  onClick={() => {
                    setParticipantStatusFilter(filter.id);
                    setParticipantPage(1);
                  }}
                  className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                    participantStatusFilter === filter.id
                      ? 'border-emerald-800 bg-emerald-800 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-800'
                  }`}
                >
                  {filter.label} ({filter.count})
                </button>
              ))}
            </div>
          </div>

          {participants.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="Chưa có sinh viên tham gia"
                description="Không có sinh viên nào được gán vào danh sách lớp của phiên điểm danh này."
              />
            </div>
          ) : filteredParticipants.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-slate-500">
              Không tìm thấy sinh viên phù hợp với bộ lọc.
            </p>
          ) : (
            <>
              <div
                role="region"
                aria-label="Danh sách sinh viên trong lớp"
                className="divide-y divide-slate-100"
              >
                {pagedParticipants.map((participant) => {
                  const studentAttempt = studentAttemptMap.get(
                    participant.user.code,
                  );
                  const isPresent = participant.status === 'present';
                  const isRejected =
                    !isPresent &&
                    studentAttempt &&
                    studentAttempt.result === 'REJECTED';
                  const isReview = studentAttempt?.result === 'REVIEW';
                  const participantStatusLabels: Record<
                    AttendanceStatus,
                    string
                  > = {
                    present: 'Có mặt',
                    late: 'Đi muộn',
                    excused: 'Có phép',
                    absent: 'Vắng',
                  };
                  const displayedStatus = isReview
                    ? '⚠️ Chờ duyệt'
                    : isRejected
                      ? '❌ Điểm danh thất bại'
                      : participantStatusLabels[participant.status];
                  const displayedStatusClass = isReview
                    ? 'bg-amber-100 text-amber-800'
                    : isRejected
                      ? 'bg-rose-100 text-rose-700'
                      : participant.status === 'present'
                        ? 'bg-emerald-100 text-emerald-700'
                        : participant.status === 'late'
                          ? 'bg-amber-100 text-amber-800'
                          : participant.status === 'excused'
                            ? 'bg-blue-100 text-blue-700'
                            : 'bg-slate-100 text-slate-600';

                  return (
                    <div
                      key={participant.user.code}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 md:px-6 hover:bg-slate-50/70 transition"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-semibold text-slate-900 text-sm">
                            {participant.user.fullname}
                          </p>
                          <span className="font-mono text-xs text-slate-400">
                            ({participant.user.code})
                          </span>
                        </div>

                        {/* Lý do từ chối check-in chi tiết */}
                        {isRejected && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            <span className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs text-rose-700">
                              <span className="font-bold">Bị từ chối:</span>
                              <span>
                                {studentAttempt.reasons.length > 0
                                  ? studentAttempt.reasons
                                      .map(formatReason)
                                      .join(', ')
                                  : 'Vị trí hoặc thiết bị không hợp lệ'}
                              </span>
                              <span className="text-rose-600">
                                · {getAttemptEvidenceSummary(studentAttempt)}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setReconciliationAttempt(studentAttempt)
                              }
                              className="rounded-md border border-emerald-700 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                            >
                              Xem đối soát
                            </button>
                          </div>
                        )}

                        {isReview && studentAttempt && (
                          <div className="mt-1.5">
                            <div className="inline-flex items-center gap-1.5 rounded-md bg-amber-50 px-2.5 py-1 text-xs text-amber-800 border border-amber-200">
                              <span className="font-bold">⚠️ Cần xem xét:</span>
                              <span>
                                {studentAttempt.reasons &&
                                studentAttempt.reasons.length > 0
                                  ? studentAttempt.reasons
                                      .map(formatReason)
                                      .join(', ')
                                  : 'Có dấu hiệu bất thường'}
                              </span>
                            </div>
                            <div className="mt-1.5 text-[11px] text-slate-600 flex flex-wrap items-center gap-1.5">
                              <span>
                                Distance {studentAttempt.distanceToCenter}m ·
                                Accuracy ±{studentAttempt.accuracy}m · Radius{' '}
                                {session.radius}m · Mock GPS{' '}
                                {studentAttempt.isMockLocation ? 'YES' : 'NO'} ·
                                Device{' '}
                                {studentAttempt.deviceTrustStatus ??
                                  'UNVERIFIED'}{' '}
                                ·{' '}
                                {attemptCountByStudent.get(
                                  studentAttempt.userCode,
                                ) ?? 1}{' '}
                                lần thử
                              </span>
                              {studentAttempt.distanceToLecturer != null && (
                                <span
                                  className={`inline-flex items-center gap-1 font-semibold ${
                                    studentAttempt.lecturerProximityVerdict ===
                                      'NEAR' ||
                                    studentAttempt.reasons?.includes(
                                      'NEAR_LECTURER',
                                    )
                                      ? 'text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5'
                                      : 'text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5'
                                  }`}
                                >
                                  {studentAttempt.lecturerProximityVerdict ===
                                    'NEAR' ||
                                  studentAttempt.reasons?.includes(
                                    'NEAR_LECTURER',
                                  )
                                    ? `🎯 Cách GV: ${studentAttempt.distanceToLecturer}m (Gần GV)`
                                    : `⚠️ Cách GV: ${studentAttempt.distanceToLecturer}m (Xa GV)`}
                                </span>
                              )}
                            </div>
                            <div className="mt-2 flex gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setReconciliationAttempt(studentAttempt)
                                }
                                className="rounded-md border border-emerald-700 bg-white px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                              >
                                Xem đối soát
                              </button>
                              <button
                                type="button"
                                onClick={() => setReviewAction({
                                  attemptId: studentAttempt.id,
                                  decision: 'APPROVED',
                                })}
                                disabled={reviewSubmittingId !== null}
                                className="rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                {reviewSubmittingId === studentAttempt.id
                                  ? 'Đang lưu...'
                                  : 'Duyệt có mặt'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setReviewAction({
                                  attemptId: studentAttempt.id,
                                  decision: 'REJECTED',
                                })}
                                disabled={reviewSubmittingId !== null}
                                className="rounded-md border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                              >
                                Từ chối
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="sm:text-right shrink-0">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${displayedStatusClass}`}
                        >
                          {displayedStatus}
                        </span>
                        {participant.checkinAt && (
                          <p className="mt-1 text-xs text-slate-500 font-mono">
                            {new Date(participant.checkinAt).toLocaleString(
                              'vi-VN',
                              { timeZone: 'Asia/Ho_Chi_Minh' },
                            )}
                          </p>
                        )}
                        {(user?.role === 'admin' ||
                          user?.role === 'organizer') && (
                          <button
                            type="button"
                            onClick={() =>
                              setStatusOverrideParticipant(participant)
                            }
                            disabled={isStatusOverrideSubmitting}
                            className="mt-2 rounded-md border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                          >
                            Sửa trạng thái
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="px-4 border-t border-slate-100">
                <Pagination
                  currentPage={safeParticipantPage}
                  totalPages={totalParticipantPages}
                  totalItems={filteredParticipants.length}
                  pageSize={PARTICIPANTS_PAGE_SIZE}
                  onPageChange={(page) => setParticipantPage(page)}
                />
              </div>
            </>
          )}
        </section>
        )}

        {/* Section: Audit Log / Nhật ký kiểm toán phục vụ khiếu nại */}
        {activeTab === 'attempts' && (
        <section className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3 md:px-6 bg-slate-50">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Nhật ký kiểm toán & Chống gian lận (Audit Log)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Ghi nhận mọi lần bấm điểm danh, tọa độ, thiết bị và lý do từ
                chối để đối soát khiếu nại
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Chế độ xem nhật ký nỗ lực"
                className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs"
              >
                <button
                  type="button"
                  onClick={() => setAttemptsViewMode('grouped')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    attemptsViewMode === 'grouped'
                      ? 'bg-[#176B45] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Nhóm theo sinh viên ({groupedAttemptsByStudent.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAttemptsViewMode('flat')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    attemptsViewMode === 'flat'
                      ? 'bg-[#176B45] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tất cả lượt thử ({attemptsList.length})
                </button>
              </div>
            </div>
          </div>

          {(() => {
            const pendingReviews = attemptsList.filter(
              (attempt) => attempt.result === 'REVIEW' && !attempt.reviewedAt,
            );
            const filteredBulkReviews = pendingReviews.filter(
              (attempt) =>
                bulkReviewFilter === 'ALL' ||
                (Array.isArray(attempt.reasons) &&
                  attempt.reasons.includes(bulkReviewFilter)),
            );
            if (pendingReviews.length === 0) return null;
            return (
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 bg-amber-50/70 px-5 py-3 md:px-6">
                <div className="flex flex-wrap items-center gap-2 text-xs text-amber-900">
                  <span className="font-semibold">
                    {pendingReviews.length} lượt REVIEW chưa xử lý
                  </span>
                  <div className="inline-flex rounded-md border border-amber-200 bg-white p-0.5">
                    {(
                      [
                        ['ALL', 'Tất cả'],
                        ['NEAR_LECTURER', 'Gần giảng viên'],
                        ['INDOOR_QR_VERIFIED', 'Có QR lớp'],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => {
                          setBulkReviewFilter(value);
                          setConfirmBulkDecision(null);
                        }}
                        className={`rounded px-2 py-0.5 font-medium transition ${
                          bulkReviewFilter === value
                            ? 'bg-amber-600 text-white'
                            : 'text-amber-900 hover:bg-amber-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <span className="text-amber-800">
                    ({filteredBulkReviews.length} lượt khớp bộ lọc)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {confirmBulkDecision ? (
                    <>
                      <span className="text-xs font-medium text-amber-950">
                        Xác nhận{' '}
                        {confirmBulkDecision === 'APPROVED'
                          ? 'duyệt'
                          : 'từ chối'}{' '}
                        {filteredBulkReviews.length} lượt?
                      </span>
                      <button
                        type="button"
                        disabled={bulkReviewSubmitting}
                        onClick={() =>
                          void handleBulkReview(confirmBulkDecision)
                        }
                        className="rounded-lg bg-[#176B45] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#105236] disabled:opacity-50"
                      >
                        {bulkReviewSubmitting ? 'Đang xử lý...' : 'Xác nhận'}
                      </button>
                      <button
                        type="button"
                        disabled={bulkReviewSubmitting}
                        onClick={() => setConfirmBulkDecision(null)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Hủy
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={
                          filteredBulkReviews.length === 0 ||
                          bulkReviewSubmitting
                        }
                        onClick={() => setConfirmBulkDecision('APPROVED')}
                        className="rounded-lg bg-[#176B45] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#105236] disabled:opacity-50"
                      >
                        Duyệt nhanh ({filteredBulkReviews.length})
                      </button>
                      <button
                        type="button"
                        disabled={
                          filteredBulkReviews.length === 0 ||
                          bulkReviewSubmitting
                        }
                        onClick={() => setConfirmBulkDecision('REJECTED')}
                        className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      >
                        Từ chối ({filteredBulkReviews.length})
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })()}

          {attemptsList.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="Chưa có nhật ký kiểm toán"
                description="Chưa có lượt nỗ lực điểm danh nào được ghi nhận trong phiên này."
              />
            </div>
          ) : attemptsViewMode === 'grouped' ? (
            <div className="divide-y divide-slate-200">
              {groupedAttemptsByStudent.map((group) => {
                const latest = group.attempts[0];
                const recordLabel =
                  group.recordStatus === 'present'
                    ? 'Có mặt'
                    : group.recordStatus === 'late'
                      ? 'Đi muộn'
                      : group.recordStatus === 'excused'
                        ? 'Có phép'
                        : group.recordStatus === 'absent'
                          ? 'Vắng'
                          : 'Chưa có bản ghi';
                const recordTone =
                  group.recordStatus === 'present'
                    ? 'bg-[#EDF4EF] text-[#176B45]'
                    : group.recordStatus === 'late'
                      ? 'bg-amber-100 text-amber-800'
                      : group.recordStatus === 'excused'
                        ? 'bg-slate-100 text-slate-700'
                        : 'bg-rose-50 text-rose-700';
                return (
                  <div key={group.key} className="p-4 md:px-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-[#18382A]">
                          {group.userFullname}{' '}
                          <span className="font-mono text-xs font-normal text-[#5D7063]">
                            ({group.userCode})
                          </span>
                        </p>
                        <p className="text-xs text-[#5D7063]">
                          {group.attempts.length} lần thử · Mới nhất:{' '}
                          <span className="font-semibold text-slate-800">
                            {latest?.result ?? 'PENDING'}
                          </span>
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${recordTone}`}
                      >
                        Bản ghi hiện hành: {recordLabel}
                      </span>
                    </div>
                    <ul className="mt-3 space-y-2 border-l-2 border-[#DDE9E0] pl-3">
                      {group.attempts.map((attempt) => (
                        <li
                          key={attempt.id}
                          className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-[#F6FAF7] px-3 py-2 text-xs"
                        >
                          <div className="space-y-0.5">
                            <span
                              className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                attempt.result === 'APPROVED'
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : attempt.result === 'REVIEW'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-rose-100 text-rose-700'
                              }`}
                            >
                              {attempt.result}
                            </span>
                            <span className="ml-2 font-mono text-[11px] text-[#5D7063]">
                              {formatServerTimestamp(attempt.serverTimestamp)}
                            </span>
                            <span className="ml-2 text-[#5D7063]">
                              {attempt.distanceToCenter}m (±{attempt.accuracy}m)
                            </span>
                            {attempt.reasons && attempt.reasons.length > 0 && (
                              <p className="text-[11px] text-slate-700">
                                {attempt.reasons.map(formatReason).join(' · ')}
                              </p>
                            )}
                          </div>
                          {attempt.deviceTrustStatus && (
                            <span className="font-mono text-[11px] text-[#5D7063]">
                              Trust: {attempt.deviceTrustStatus}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          ) : (
            <>
              <div
                role="region"
                aria-label="Nhật ký kiểm toán"
                className="overflow-x-auto"
              >
                <table className="w-full table-fixed text-left text-xs text-slate-600">
                  <thead className="sticky top-0 z-10 bg-slate-100/70 text-xs uppercase text-slate-500 font-semibold">
                    <tr>
                      <th className="w-[12%] px-2 py-3">Thời gian server (UTC+7)</th>
                      <th className="w-[12%] px-2 py-3">Sinh viên</th>
                      <th className="w-[9%] px-2 py-3">Kết quả</th>
                      <th className="w-[11%] px-2 py-3">Khoảng cách / Sai số</th>
                      <th className="w-[6%] px-2 py-3">Mock GPS</th>
                      <th className="w-[11%] px-2 py-3">BLE / Tầng</th>
                      <th className="w-[11%] px-2 py-3">Thiết bị (Device ID)</th>
                      <th className="w-[8%] px-2 py-3">Trust</th>
                      <th className="w-[5%] px-2 py-3">Lần thử</th>
                      <th className="w-[15%] px-2 py-3">Lý do từ chối</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedAttempts.map((attempt) => (
                      <tr
                        key={attempt.id}
                        className="hover:bg-slate-50/80 transition"
                      >
                        <td className="break-words px-2 py-2.5 font-mono text-[11px] leading-4 text-slate-500">
                          {formatServerTimestamp(attempt.serverTimestamp)}
                        </td>
                        <td className="break-words px-2 py-2.5">
                          <p className="font-semibold text-slate-900 text-xs">
                            {attempt.userFullname}
                          </p>
                          <p className="text-xs text-slate-400 font-mono">
                            {attempt.userCode}
                          </p>
                        </td>
                        <td className="break-words px-2 py-2.5">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${
                              attempt.result === 'APPROVED'
                                ? 'bg-emerald-100 text-emerald-700'
                                : attempt.result === 'REVIEW'
                                  ? 'bg-amber-100 text-amber-700'
                                  : 'bg-rose-100 text-rose-700'
                            }`}
                          >
                            {attempt.result === 'APPROVED'
                              ? '✅ APPROVED'
                              : attempt.result === 'REVIEW'
                                ? '⚠️ REVIEW'
                                : '❌ REJECTED'}
                          </span>
                          {attempt.reviewedAt && (
                            <p className="mt-1 max-w-48 text-[11px] text-slate-500">
                              Đã xử lý{' '}
                              {formatServerTimestamp(attempt.reviewedAt)}
                              {attempt.reviewedBy
                                ? ` · GV #${attempt.reviewedBy}`
                                : ''}
                              {attempt.reviewNote
                                ? ` · ${attempt.reviewNote}`
                                : ''}
                            </p>
                          )}
                          {attempt.reviewReason && (
                            <p className="mt-1 max-w-48 text-[11px] text-slate-500">
                              Lý do duyệt:{' '}
                              {reviewReasonLabels[
                                attempt.reviewReason as AttendanceReviewReason
                              ] ?? attempt.reviewReason}
                            </p>
                          )}
                        </td>
                        <td className="break-words px-2 py-2.5">
                          <span className="font-semibold text-slate-800">
                            {attempt.distanceToCenter}m
                          </span>
                          <span className="text-slate-400">
                            {' '}
                            (bán kính {session.radius}m, ±{attempt.accuracy}m)
                          </span>
                        </td>
                        <td className="break-words px-2 py-2.5">
                          {attempt.isMockLocation ? (
                            <span className="font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                              🚨 Mocked
                            </span>
                          ) : (
                            <span className="text-slate-500 font-medium">
                              Thật
                            </span>
                          )}
                        </td>
                        <td className="break-words px-2 py-2.5">
                          {(() => {
                            const ble = getBleEvidenceSummary(attempt.metadata);
                            return ble ? (
                              <span title={ble.reason ?? undefined}>
                                <span className="font-medium text-slate-700">
                                  {ble.label}
                                </span>
                                {ble.details && (
                                  <span className="block text-slate-500">
                                    {ble.details}
                                  </span>
                                )}
                                {ble.reason && (
                                  <span className="block text-rose-700">
                                    {ble.reason}
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            );
                          })()}
                        </td>
                        <td
                          className="break-all px-2 py-2.5 font-mono text-[11px] leading-4 text-slate-600"
                          title={attempt.deviceId}
                        >
                          {attempt.deviceId}
                        </td>
                        <td className="break-words px-2 py-2.5 text-[11px] text-amber-700">
                          <span
                            className={
                              attempt.deviceTrustStatus === 'TRUSTED'
                                ? 'text-emerald-700'
                                : attempt.deviceTrustStatus === 'BLOCKED'
                                  ? 'text-rose-700'
                                  : 'text-amber-700'
                            }
                          >
                            {attempt.deviceTrustStatus ?? 'UNVERIFIED'}
                          </span>
                          {user?.role === 'admin' &&
                            attempt.registeredDeviceId && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {attempt.deviceTrustStatus !== 'TRUSTED' && (
                                  <button
                                    type="button"
                                    disabled={
                                      deviceUpdatingId ===
                                      attempt.registeredDeviceId
                                    }
                                    onClick={() =>
                                      void handleDeviceTrust(
                                        attempt.registeredDeviceId!,
                                        'TRUSTED',
                                      )
                                    }
                                    className="rounded bg-emerald-50 hover:bg-emerald-100 px-1.5 py-1 text-[10px] font-semibold text-emerald-800 disabled:opacity-50"
                                    title="Miễn thiếu token/proof hoặc lỗi cấu hình provider đúng một lượt; nonce, GPS, root, emulator và replay vẫn bị kiểm tra"
                                  >
                                    Trust
                                  </button>
                                )}
                                {attempt.deviceTrustStatus !== 'BLOCKED' && (
                                  <button
                                    type="button"
                                    disabled={
                                      deviceUpdatingId ===
                                      attempt.registeredDeviceId
                                    }
                                    onClick={() =>
                                      void handleDeviceTrust(
                                        attempt.registeredDeviceId!,
                                        'BLOCKED',
                                      )
                                    }
                                    className="rounded bg-rose-50 hover:bg-rose-100 px-1.5 py-1 text-[10px] font-semibold text-rose-800 disabled:opacity-50"
                                    title="Chặn thiết bị này"
                                  >
                                    Block
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={
                                    deviceUpdatingId ===
                                    attempt.registeredDeviceId
                                  }
                                  onClick={() =>
                                    void handleResetDevice(
                                      attempt.registeredDeviceId!,
                                      attempt.userCode,
                                    )
                                  }
                                  className="rounded bg-blue-50 hover:bg-blue-100 px-1.5 py-1 text-[10px] font-semibold text-blue-800 disabled:opacity-50"
                                  title="Gỡ thiết bị cũ để sinh viên đổi điện thoại mới"
                                >
                                  Đổi máy
                                </button>
                              </div>
                            )}
                        </td>
                        <td className="break-words px-2 py-2.5 text-slate-700">
                          {attemptCountByStudent.get(attempt.userCode) ?? 1}
                        </td>
                        <td className="break-words px-2 py-2.5 font-medium text-rose-600">
                          {attempt.reasons && attempt.reasons.length > 0
                            ? attempt.reasons.map(formatReason).join(', ')
                            : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="px-4 border-t border-slate-100">
                <Pagination
                  currentPage={safeAttemptPage}
                  totalPages={totalAttemptPages}
                  totalItems={attemptsList.length}
                  pageSize={ATTEMPTS_PAGE_SIZE}
                  onPageChange={(page) => setAttemptPage(page)}
                />
              </div>
            </>
          )}
        </section>
        )}

        {activeTab === 'timeline' && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 md:px-6">
            <h2 className="text-base font-bold text-slate-900">
              Audit timeline
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Lịch sử append-only; raw attempt vẫn được giữ kể cả sau quyết định
              review.
            </p>
          </div>
          {timelineItems.length === 0 ? (
            <p className="p-5 text-sm text-slate-500">Chưa có history event.</p>
          ) : (
            <div
              role="region"
              aria-label="Audit timeline"
            >
              <ol className="divide-y divide-slate-100">
                {timelineItems.map((item) => (
                  <li
                    key={item.key}
                    className="flex flex-wrap items-start justify-between gap-3 px-5 py-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-800">
                        {item.title}
                        {item.event?.attemptId
                          ? ` · Attempt #${item.event.attemptId}`
                          : ''}
                        {item.groupedCount > 1 && (
                          <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                            {item.groupedCount} bản ghi gộp
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {item.event?.reasons.map(formatReason).join(', ')}
                        {item.event?.reviewReason
                          ? ` · Lý do review: ${reviewReasonLabels[item.event.reviewReason as AttendanceReviewReason] ?? item.event.reviewReason}`
                          : ''}
                      </p>
                      {item.event?.note && (
                        <p className="mt-1 text-xs text-slate-500">
                          {item.event.note}
                        </p>
                      )}
                    </div>
                    <div className="text-right text-[11px] text-slate-500">
                      <p>{formatServerTimestamp(item.timestamp)}</p>
                      <p>{item.actorName ?? 'System'}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>
        )}

        {activeTab === 'statistics' && (
          <SessionStatisticsTab
            openAt={session.openAt}
            closeAt={session.closeAt}
            radius={session.radius}
            participants={participants}
            attempts={attemptsList}
            formatReason={formatReason}
          />
        )}

        {reconciliationAttempt && (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="attempt-reconciliation-title"
            onClick={() => setReconciliationAttempt(null)}
          >
            <section
              className="my-auto max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
                <div>
                  <h2
                    id="attempt-reconciliation-title"
                    className="text-lg font-bold text-slate-900"
                  >
                    Đối soát lượt điểm danh
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    {reconciliationAttempt.userFullname} ·{' '}
                    {reconciliationAttempt.userCode} · Attempt #
                    {reconciliationAttempt.id}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Server time:{' '}
                    {formatServerTimestamp(
                      reconciliationAttempt.serverTimestamp,
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReconciliationAttempt(null)}
                  aria-label="Đóng đối soát"
                  className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                >
                  <MdClose aria-hidden="true" className="text-xl" />
                </button>
              </header>

              <div className="space-y-4 p-5">
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                  <p className="font-semibold text-rose-900">
                    {reconciliationAttempt.result ?? 'Chưa có kết quả'}
                    {reconciliationAttempt.reasons.length > 0
                      ? ` · ${reconciliationAttempt.reasons.map(formatReason).join(', ')}`
                      : ''}
                  </p>
                  {reconciliationAttempt.reasons.includes(
                    'ATTEMPT_INCOMPLETE',
                  ) && (
                    <p className="mt-1 text-sm text-rose-800">
                      Hệ thống không nhận được kết quả xử lý hoàn chỉnh trước
                      khi lượt thử hết thời gian chờ. Đây là trạng thái xử lý
                      của attempt; các bằng chứng bên dưới giúp đối chiếu thêm
                      và không tự kết luận riêng nguyên nhân GPS.
                    </p>
                  )}
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <article className="rounded-xl border border-slate-200 p-4">
                    <h3 className="font-semibold text-slate-900">
                      1. Vị trí và GPS
                    </h3>
                    <dl className="mt-3 space-y-2 text-sm">
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">Khoảng cách / bán kính</dt>
                        <dd className="text-right font-medium text-slate-800">
                          {reconciliationAttempt.distanceToCenter}m / {session.radius}m
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">Sai số GPS</dt>
                        <dd className="text-right font-medium text-slate-800">
                          ±{reconciliationAttempt.accuracy}m
                          {session.gpsAccuracyThreshold != null
                            ? ` · ngưỡng ${session.gpsAccuracyThreshold}m`
                            : ' · chưa cấu hình ngưỡng riêng'}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-slate-500">Mock GPS</dt>
                        <dd
                          className={`font-semibold ${
                            reconciliationAttempt.isMockLocation
                              ? 'text-rose-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {reconciliationAttempt.isMockLocation
                            ? 'Có dấu hiệu'
                            : 'Không phát hiện'}
                        </dd>
                      </div>
                      <div className="break-all text-xs text-slate-500">
                        Tọa độ: {reconciliationAttempt.latitude},{' '}
                        {reconciliationAttempt.longitude}
                      </div>
                    </dl>
                  </article>

                  <article className="rounded-xl border border-slate-200 p-4">
                    <h3 className="font-semibold text-slate-900">
                      2. BLE / tầng
                    </h3>
                    <p className="mt-2 text-sm text-slate-600">
                      Chính sách phiên:{' '}
                      <strong>{session.bleVerificationMode}</strong>
                    </p>
                    {(() => {
                      const ble = getBleEvidenceSummary(
                        reconciliationAttempt.metadata,
                      );
                      return ble ? (
                        <div className="mt-2 rounded-lg bg-slate-50 p-3 text-sm">
                          <p className="font-semibold text-slate-800">
                            {ble.label}
                          </p>
                          {ble.details && (
                            <p className="mt-1 text-xs text-slate-600">
                              {ble.details}
                            </p>
                          )}
                          {ble.reason && (
                            <p className="mt-1 text-xs text-rose-700">
                              {ble.reason}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="mt-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-500">
                          Không có bằng chứng BLE trong metadata của lượt thử.
                        </p>
                      );
                    })()}
                  </article>

                  <article className="rounded-xl border border-slate-200 p-4 md:col-span-2">
                    <h3 className="font-semibold text-slate-900">
                      3. Thiết bị và trust
                    </h3>
                    <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                      <p className="break-all text-slate-700">
                        Device ID: <strong>{reconciliationAttempt.deviceId}</strong>
                      </p>
                      <p className="text-slate-700">
                        Trạng thái liên kết hiện tại:{' '}
                        <strong>
                          {reconciliationAttempt.deviceTrustStatus ??
                            'UNVERIFIED'}
                        </strong>
                      </p>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">
                      Trạng thái trust lấy từ thiết bị đang liên kết hiện tại;
                      không phải snapshot lịch sử tại thời điểm attempt.
                    </p>
                  </article>
                </div>

                <p className="text-xs text-slate-500">
                  Tóm tắt bằng chứng: {getAttemptEvidenceSummary(reconciliationAttempt)}
                </p>
              </div>
            </section>
          </div>
        )}

        {statusOverrideParticipant && (
          <AttendanceStatusOverrideDialog
            participant={statusOverrideParticipant}
            isSubmitting={isStatusOverrideSubmitting}
            onClose={() => setStatusOverrideParticipant(null)}
            onSubmit={handleStatusOverride}
          />
        )}

        <ReasonModal
          isOpen={reviewAction !== null}
          title={
            reviewAction?.decision === 'APPROVED'
              ? 'Duyệt lượt điểm danh'
              : 'Từ chối lượt điểm danh'
          }
          description="Nhập lý do để lưu vào lịch sử xử lý điểm danh."
          minimumLength={3}
          submitLabel={
            reviewAction?.decision === 'APPROVED' ? 'Duyệt có mặt' : 'Từ chối'
          }
          choiceLabel="Mã lý do từ chối"
          choices={
            reviewAction?.decision === 'REJECTED'
              ? reviewReasonOptions
              : undefined
          }
          defaultChoice="OTHER"
          onClose={() => setReviewAction(null)}
          onSubmit={(note, choice) => {
            if (!reviewAction) return Promise.resolve(false);
            const reviewReason = isAttendanceReviewReason(choice)
              ? choice
              : undefined;
            if (
              reviewAction.decision === 'REJECTED' &&
              !reviewReason
            ) {
              toast.error('Vui lòng chọn mã lý do hợp lệ.');
              return Promise.resolve(false);
            }
            return handleReviewAttempt(
              reviewAction.attemptId,
              reviewAction.decision,
              note,
              reviewAction.decision === 'REJECTED'
                ? reviewReason
                : undefined,
            );
          }}
        />

        {/* Modal xác nhận Đóng / Hủy / Xóa Session */}
        <ConfirmModal
          isOpen={modalState.isOpen}
          title={
            modalState.type === 'delete'
              ? 'Xác nhận xóa phiên điểm danh'
              : modalState.type === 'cancel'
                ? 'Xác nhận hủy phiên điểm danh'
                : 'Xác nhận kết thúc phiên điểm danh'
          }
          message={
            modalState.type === 'delete'
              ? `Xóa phiên "${session.title}" sẽ xóa vĩnh viễn ${participants.length} bản ghi điểm danh, ${attemptsList.length} lượt thử và ${historyEvents.length} sự kiện lịch sử. Webhook delivery liên quan cũng bị xóa; AuditLog hệ thống được giữ lại. Thao tác này không thể khôi phục.`
              : modalState.type === 'cancel'
                ? `Bạn có chắc chắn muốn hủy phiên "${session.title}"? Phiên sẽ không thể tiếp tục nhận điểm danh.`
                : `Bạn có chắc chắn muốn đóng phiên "${session.title}" ngay bây giờ? Sinh viên sẽ không thể tiếp tục gửi yêu cầu điểm danh cho phiên này.`
          }
          confirmText={
            modalState.type === 'delete'
              ? 'Xóa vĩnh viễn'
              : modalState.type === 'cancel'
                ? 'Hủy phiên'
                : 'Đóng phiên ngay'
          }
          cancelText="Hủy bỏ"
          variant={modalState.type === 'close' ? 'warning' : 'danger'}
          isLoading={modalState.isSubmitting}
          onConfirm={handleConfirmAction}
          onClose={() =>
            !modalState.isSubmitting &&
            setModalState((prev) => ({ ...prev, isOpen: false }))
          }
        />
      </div>
    </div>
  );
};

export default SessionDetailPage;
