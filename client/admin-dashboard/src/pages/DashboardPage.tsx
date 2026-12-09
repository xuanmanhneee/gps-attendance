import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  MdCheckCircleOutline,
  MdClose,
  MdEventNote,
  MdGroups,
  MdInfoOutline,
  MdOutlineRateReview,
  MdPersonOff,
  MdRefresh,
  MdSearch,
} from 'react-icons/md';
import type { LecturerAttendanceAnalytics } from '@gps-attendance/shared';
import { toast } from 'react-toastify';
import { attendanceSessionsApi } from '../api/attendance-sessions.api';
import { CreateSessionModal } from '../components/CreateSessionModal';
import DashboardSidebar from '../components/DashboardSidebar';
import SessionTable from '../components/SessionTable';
import { useAttendanceSessions } from '../hooks/useAttendanceSessions';
import { useAuth } from '../hooks/useAuth';

const RISK_LIST_LIMIT = 5;
const REVIEW_DETAIL_BATCH_SIZE = 5;
type DashboardReviewItem = LecturerAttendanceAnalytics['reviewItems'][number];

const sessionStatusLabels = {
  open: 'Đang diễn ra',
  pending: 'Sắp diễn ra',
  closed: 'Đã kết thúc',
  cancelled: 'Đã hủy',
};

const DashboardPage = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [analytics, setAnalytics] = useState<LecturerAttendanceAnalytics | null>(null);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [isAnalyticsLoading, setIsAnalyticsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [riskSearch, setRiskSearch] = useState('');
  const [openSummaryMetric, setOpenSummaryMetric] = useState<string | null>(null);
  const [legacyReviewItems, setLegacyReviewItems] = useState<DashboardReviewItem[] | null>(null);
  const [isReviewItemsLoading, setIsReviewItemsLoading] = useState(false);
  const [reviewItemsError, setReviewItemsError] = useState<string | null>(null);
  const summaryGridRef = useRef<HTMLDivElement>(null);
  const {
    sessions,
    isLoading,
    error: sessionsError,
    createSession,
    closeSession,
    deleteSession,
    reload: reloadSessions,
  } = useAttendanceSessions();
  const atRiskStudents = useMemo(
    () => (Array.isArray(analytics?.atRiskStudents) ? analytics.atRiskStudents : []),
    [analytics],
  );
  const studentsWithMoreThanFiveAbsences = useMemo(
    () => atRiskStudents.filter((student) => student.absentCount > 5),
    [atRiskStudents],
  );
  const hasReviewItemsResponse = Array.isArray(analytics?.reviewItems);
  const pendingReviewItems = useMemo(
    () =>
      hasReviewItemsResponse
        ? analytics.reviewItems
        : legacyReviewItems ?? [],
    [analytics, hasReviewItemsResponse, legacyReviewItems],
  );
  const groupedPendingReviewItems = useMemo(() => {
    const groups = new Map<
      string,
      { item: DashboardReviewItem; attemptCount: number }
    >();

    for (const item of pendingReviewItems) {
      const key = `${item.sessionId}:${item.userId}`;
      const existing = groups.get(key);
      if (existing) {
        existing.attemptCount += 1;
      } else {
        groups.set(key, { item, attemptCount: 1 });
      }
    }

    return [...groups.values()];
  }, [pendingReviewItems]);
  const filteredAtRiskStudents = useMemo(() => {
    const query = riskSearch.trim().toLocaleLowerCase('vi');
    if (!query) return studentsWithMoreThanFiveAbsences;
    return studentsWithMoreThanFiveAbsences.filter((student) =>
      [student.fullname, student.userCode].some((value) =>
        value.toLocaleLowerCase('vi').includes(query),
      ),
    );
  }, [riskSearch, studentsWithMoreThanFiveAbsences]);
  const recentSessions = useMemo(
    () =>
      [...sessions]
        .sort(
          (left, right) =>
            Date.parse(right.openAt) - Date.parse(left.openAt),
        )
        .slice(0, RISK_LIST_LIMIT),
    [sessions],
  );

  const closeSummaryMetric = useCallback(() => {
    setOpenSummaryMetric(null);
    setIsReviewItemsLoading(false);
  }, []);

  useEffect(() => {
    if (!openSummaryMetric) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !summaryGridRef.current?.contains(event.target)
      ) {
        closeSummaryMetric();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeSummaryMetric();
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [closeSummaryMetric, openSummaryMetric]);

  useEffect(() => {
    if (
      openSummaryMetric !== 'reviews' ||
      !analytics ||
      hasReviewItemsResponse ||
      analytics.reviewCount === 0
    ) {
      return;
    }

    let isCurrent = true;

    const loadReviewItemsFromSessionDetails = async () => {
      const reviewItems: DashboardReviewItem[] = [];

      for (let index = 0; index < sessions.length; index += REVIEW_DETAIL_BATCH_SIZE) {
        const sessionBatch = sessions.slice(index, index + REVIEW_DETAIL_BATCH_SIZE);
        const sessionDetails = await Promise.all(
          sessionBatch.map((session) => attendanceSessionsApi.getDetail(session.id, true)),
        );

        for (const detail of sessionDetails) {
          for (const attempt of detail.attempts ?? []) {
            if (attempt.result !== 'REVIEW') continue;
            reviewItems.push({
              attemptId: attempt.id,
              sessionId: detail.id,
              sessionTitle: detail.title,
              sessionOpenAt: detail.openAt,
              userId: attempt.userId,
              userCode: attempt.userCode,
              fullname: attempt.userFullname,
              reasons: attempt.reasons,
              attemptedAt: attempt.serverTimestamp,
            });
          }
        }
      }

      reviewItems.sort(
        (left, right) =>
          Date.parse(right.attemptedAt) - Date.parse(left.attemptedAt),
      );
      if (isCurrent) setLegacyReviewItems(reviewItems);
    };

    loadReviewItemsFromSessionDetails()
      .catch(() => {
        if (isCurrent) {
          setReviewItemsError('Không thể tải danh sách điểm danh cần xử lý.');
        }
      })
      .finally(() => {
        if (isCurrent) setIsReviewItemsLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [analytics, hasReviewItemsResponse, openSummaryMetric, sessions]);

  const loadAnalytics = useCallback(async () => {
    setIsAnalyticsLoading(true);
    try {
      setAnalytics(await attendanceSessionsApi.getAnalytics());
      setAnalyticsError(null);
      setLastUpdatedAt(new Date());
    } catch {
      setAnalyticsError('Không thể tải thống kê chuyên cần.');
    } finally {
      setIsAnalyticsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isCurrent = true;
    attendanceSessionsApi
      .getAnalytics()
      .then((data) => {
        if (!isCurrent) return;
        setAnalytics(data);
        setAnalyticsError(null);
        setLastUpdatedAt(new Date());
      })
      .catch(() => {
        if (isCurrent) setAnalyticsError('Không thể tải thống kê chuyên cần.');
      })
      .finally(() => {
        if (isCurrent) setIsAnalyticsLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, []);

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const refreshDashboard = async () => {
    setIsRefreshing(true);
    await Promise.all([reloadSessions(), loadAnalytics()]);
    setIsRefreshing(false);
  };

  const scrollToDashboardSection = (sectionId: string) => {
    closeSummaryMetric();
    document.getElementById(sectionId)?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  };

  const summaryCards = [
        {
          key: 'attendance',
          label: 'Chuyên cần',
          value: analytics ? `${analytics.attendanceRate}%` : '—',
          note: 'Tỷ lệ trên các lượt điểm danh',
          description: 'Tổng hợp trạng thái các lượt điểm danh trong phạm vi thống kê.',
          details: analytics
            ? [
                { label: 'Có mặt', value: analytics.presentCount },
                { label: 'Đi trễ', value: analytics.lateCount },
                { label: 'Được miễn', value: analytics.excusedCount },
                { label: 'Vắng', value: analytics.absentCount },
                { label: 'Tổng lượt ghi nhận', value: analytics.totalRecords },
              ]
            : [],
          Icon: MdCheckCircleOutline,
          tone: 'blue',
        },
        {
          key: 'students',
          label: 'Sinh viên',
          value: analytics?.totalStudents ?? '—',
          note: 'Tổng số sinh viên',
          description: 'Số sinh viên có bản ghi điểm danh. Danh sách bên dưới là nhóm đang được theo dõi.',
          details: [],
          Icon: MdGroups,
          tone: 'indigo',
        },
        {
          key: 'sessions',
          label: 'Buổi học',
          value: analytics?.totalSessions ?? '—',
          note: 'Tổng số buổi học',
          description: 'Thông tin ngắn gọn các buổi học gần đây trong phạm vi thống kê.',
          details: [],
          Icon: MdEventNote,
          tone: 'cyan',
        },
        {
          key: 'absences',
          label: 'Lượt vắng',
          value: analytics?.absentCount ?? '—',
          note: 'Lượt vắng được ghi nhận',
          description: 'Các sinh viên có lượt vắng, lấy từ danh sách theo dõi hiện có.',
          details: analytics
            ? [
                { label: 'Lượt vắng', value: analytics.absentCount },
                { label: 'Tổng lượt ghi nhận', value: analytics.totalRecords },
              ]
            : [],
          Icon: MdPersonOff,
          tone: 'rose',
        },
        {
          key: 'reviews',
          label: 'Chờ xem xét',
          value: analytics?.reviewCount ?? '—',
          note: 'Lượt điểm danh cần xử lý',
          description: 'Danh sách sinh viên và buổi học có lượt điểm danh đang chờ xem xét.',
          details: [],
          Icon: MdOutlineRateReview,
          tone: 'amber',
        },
      ];
  const openSummaryCard = summaryCards.find(({ key }) => key === openSummaryMetric);
  const summaryStudents =
    openSummaryCard?.key === 'students'
      ? studentsWithMoreThanFiveAbsences
      : atRiskStudents;

  const toneClasses: Record<string, string> = {
    blue: 'bg-blue-50 text-blue-700',
    indigo: 'bg-indigo-50 text-indigo-700',
    cyan: 'bg-cyan-50 text-cyan-700',
    rose: 'bg-rose-50 text-rose-700',
    amber: 'bg-amber-50 text-amber-700',
  };
  const hasDashboardError = Boolean(analyticsError || sessionsError);
  const isDashboardLoading = isAnalyticsLoading || isLoading;
  const analyticsScope = user?.role === 'admin'
    ? 'Toàn bộ phiên điểm danh'
    : 'Các phiên do bạn tạo';

  return (
    <div className="flex h-dvh overflow-hidden bg-slate-50 font-sans text-slate-900">
      <DashboardSidebar user={user} onLogout={handleLogout} />

      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1600px] space-y-7 p-4 sm:p-6 xl:p-8">
          <header className="flex flex-col justify-between gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:p-6">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-700">
                GPS Attendance
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
                Tổng quan điểm danh
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                Giám sát chuyên cần, phát hiện trường hợp cần theo dõi và quản lý phiên điểm danh.
              </p>
              <p className="mt-3 text-xs text-slate-500">
                {new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full' }).format(new Date())}
                <span className="mx-2 text-slate-300">•</span>
                Cập nhật lần cuối:{' '}
                {lastUpdatedAt
                  ? lastUpdatedAt.toLocaleTimeString('vi-VN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Chưa cập nhật'}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <span className={`inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium ${
                hasDashboardError
                  ? 'border-amber-200 bg-amber-50 text-amber-800'
                  : isDashboardLoading
                    ? 'border-slate-200 bg-slate-50 text-slate-600'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}>
                <span aria-hidden="true" className={`h-2 w-2 rounded-full ${
                  hasDashboardError
                    ? 'bg-amber-500'
                    : isDashboardLoading
                      ? 'bg-slate-400'
                      : 'bg-emerald-500'
                }`} />
                {hasDashboardError ? 'Có dữ liệu chưa tải được' : isDashboardLoading ? 'Đang tải dữ liệu' : 'Dữ liệu đã cập nhật'}
              </span>
              <button
                type="button"
                onClick={() => void refreshDashboard()}
                disabled={isRefreshing}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
              >
                <MdRefresh aria-hidden="true" className={`text-lg ${isRefreshing ? 'animate-spin' : ''}`} />
                {isRefreshing ? 'Đang làm mới' : 'Làm mới'}
              </button>
            </div>
          </header>

          {analyticsError && (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              {analyticsError}
            </p>
          )}

          <section aria-label="Thống kê chuyên cần">
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Tổng quan</h2>
                <p className="mt-0.5 text-sm text-slate-500">Các chỉ số từ dữ liệu điểm danh hiện có</p>
              </div>
            </div>
            <div ref={summaryGridRef} className="relative">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
                {isAnalyticsLoading && !analytics
                  ? Array.from({ length: 5 }, (_, index) => (
                      <div key={index} className="min-h-36 animate-pulse rounded-xl border border-slate-200 bg-white p-5">
                        <div className="h-10 w-10 rounded-xl bg-slate-100" />
                        <div className="mt-5 h-3 w-24 rounded bg-slate-100" />
                        <div className="mt-2 h-7 w-16 rounded bg-slate-100" />
                      </div>
                    ))
                  : summaryCards.map(({ key, label, value, note, Icon, tone }) => {
                      const isOpen = openSummaryMetric === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          aria-haspopup="dialog"
                          aria-expanded={isOpen}
                          aria-controls={`summary-popover-${key}`}
                          disabled={!analytics}
                          onClick={() => {
                            const nextMetric = openSummaryMetric === key ? null : key;
                            setOpenSummaryMetric(nextMetric);
                            if (
                              nextMetric === 'reviews' &&
                              analytics &&
                              !hasReviewItemsResponse &&
                              analytics.reviewCount > 0
                            ) {
                              setLegacyReviewItems(null);
                              setReviewItemsError(null);
                              setIsReviewItemsLoading(true);
                            } else {
                              setIsReviewItemsLoading(false);
                            }
                          }}
                          className="group min-h-36 w-full rounded-xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-default disabled:hover:translate-y-0 disabled:hover:border-slate-200 disabled:hover:shadow-sm"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className={`grid h-11 w-11 place-items-center rounded-xl ${toneClasses[tone]}`}>
                              <Icon aria-hidden="true" className="text-[22px]" />
                            </div>
                            {label === 'Chờ xem xét' && Number(value) > 0 && (
                              <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                                Cần xử lý
                              </span>
                            )}
                          </div>
                          <p className="mt-4 text-sm font-medium text-slate-500">{label}</p>
                          <div className="mt-1 flex items-end justify-between gap-2">
                            <p className="text-3xl font-bold tracking-tight text-slate-950">{value}</p>
                            <p className="pb-1 text-xs text-slate-500">{note}</p>
                          </div>
                          <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-blue-700">
                            <MdInfoOutline aria-hidden="true" className="text-base" />
                            Xem chi tiết
                          </span>
                        </button>
                      );
                    })}
              </div>

              {openSummaryCard && analytics && (
                <section
                  id={`summary-popover-${openSummaryCard.key}`}
                  role="dialog"
                  aria-label={`Chi tiết ${openSummaryCard.label}`}
                  className="absolute left-0 top-full z-40 mt-2 flex max-h-[28rem] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-4 text-left shadow-xl"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">{openSummaryCard.label}</h3>
                      <p className="mt-2 text-2xl font-bold tracking-tight text-slate-950">{openSummaryCard.value}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{openSummaryCard.note}</p>
                    </div>
                    <button
                      type="button"
                      onClick={closeSummaryMetric}
                      aria-label={`Đóng chi tiết ${openSummaryCard.label}`}
                      className="rounded-md p-1 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      <MdClose aria-hidden="true" className="text-lg" />
                    </button>
                  </div>
                  <div className="mt-3 min-h-0 overflow-y-auto">
                    <p className="text-sm leading-5 text-slate-600">{openSummaryCard.description}</p>
                    {openSummaryCard.details.length > 0 && (
                      <dl className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-100 px-3">
                        {openSummaryCard.details.map((detail) => (
                          <div key={detail.label} className="flex items-center justify-between gap-3 py-2 text-sm">
                            <dt className="text-slate-600">{detail.label}</dt>
                            <dd className="font-semibold tabular-nums text-slate-900">{detail.value}</dd>
                          </div>
                        ))}
                      </dl>
                    )}

                    {(openSummaryCard.key === 'students' || openSummaryCard.key === 'absences') && (
                      <div className="mt-3">
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                          {openSummaryCard.key === 'students' ? 'Sinh viên cần theo dõi' : 'Sinh viên có lượt vắng'}
                        </p>
                        {summaryStudents.length === 0 ? (
                          <p className="rounded-lg bg-slate-50 px-3 py-4 text-center text-sm text-slate-500">
                            {openSummaryCard.key === 'students'
                              ? 'Chưa có sinh viên vắng trên 5 buổi.'
                              : 'Chưa có sinh viên có lượt vắng.'}
                          </p>
                        ) : (
                          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100">
                            {summaryStudents.slice(0, RISK_LIST_LIMIT).map((student) => (
                              <li key={student.userId} className="flex items-center justify-between gap-3 px-3 py-2.5">
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-medium text-slate-800">{student.fullname}</p>
                                  <p className="font-mono text-xs text-slate-500">{student.userCode}</p>
                                </div>
                                <span className="shrink-0 rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">
                                  {student.absentCount} / {student.totalSessions} vắng
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {summaryStudents.length > 0 && (
                          <button
                            type="button"
                            onClick={() => scrollToDashboardSection('student-monitoring')}
                            className="mt-2 text-sm font-semibold text-blue-700 hover:text-blue-800"
                          >
                            Mở danh sách theo dõi
                          </button>
                        )}
                      </div>
                    )}

                    {openSummaryCard.key === 'sessions' && (
                      <div className="mt-3">
                        {recentSessions.length === 0 ? (
                          <p className="rounded-lg bg-slate-50 px-3 py-4 text-center text-sm text-slate-500">
                            Chưa có buổi học nào.
                          </p>
                        ) : (
                          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100">
                            {recentSessions.map((session) => (
                              <li key={session.id}>
                                <button
                                  type="button"
                                  onClick={() => navigate(`/sessions/${session.id}`)}
                                  className="w-full px-3 py-2.5 text-left transition hover:bg-slate-50"
                                >
                                  <span className="flex items-start justify-between gap-3">
                                    <span className="truncate text-sm font-semibold text-slate-800">{session.title}</span>
                                    <span className="shrink-0 text-[11px] font-medium text-slate-500">
                                      {sessionStatusLabels[session.status]}
                                    </span>
                                  </span>
                                  <span className="mt-1 block text-xs text-slate-500">
                                    {new Date(session.openAt).toLocaleString('vi-VN', {
                                      day: '2-digit',
                                      month: '2-digit',
                                      year: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        {sessions.length > recentSessions.length && (
                          <button
                            type="button"
                            onClick={() => scrollToDashboardSection('attendance-sessions')}
                            className="mt-2 text-sm font-semibold text-blue-700 hover:text-blue-800"
                          >
                            Xem toàn bộ danh sách buổi học
                          </button>
                        )}
                      </div>
                    )}

                    {openSummaryCard.key === 'reviews' && (
                      <div className="mt-3">
                        {isReviewItemsLoading ? (
                          <p className="rounded-lg bg-slate-50 px-3 py-4 text-center text-sm text-slate-500">
                            Đang tải danh sách điểm danh cần xử lý…
                          </p>
                        ) : reviewItemsError ? (
                          <p role="alert" className="rounded-lg bg-rose-50 px-3 py-4 text-center text-sm text-rose-700">
                            {reviewItemsError}
                          </p>
                        ) : groupedPendingReviewItems.length === 0 ? (
                          <p className="rounded-lg bg-slate-50 px-3 py-4 text-center text-sm text-slate-500">
                            {analytics.reviewCount > 0
                              ? `Có ${analytics.reviewCount} lượt chờ xử lý nhưng chưa tải được danh sách chi tiết. Hãy làm mới dashboard.`
                              : 'Không có lượt điểm danh nào đang chờ xử lý.'}
                          </p>
                        ) : (
                          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100">
                            {groupedPendingReviewItems.map(({ item, attemptCount }) => (
                              <li key={`${item.sessionId}:${item.userId}`}>
                                <button
                                  type="button"
                                  onClick={() => navigate(`/sessions/${item.sessionId}`)}
                                  className="w-full px-3 py-2.5 text-left transition hover:bg-amber-50/60"
                                >
                                  <span className="flex items-start justify-between gap-3">
                                    <span className="truncate text-sm font-semibold text-slate-800">{item.fullname}</span>
                                    <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                      {attemptCount > 1 ? `${attemptCount} lượt` : 'Cần xử lý'}
                                    </span>
                                  </span>
                                  <span className="mt-0.5 block font-mono text-xs text-slate-500">
                                    {item.userCode} · {item.sessionTitle}
                                  </span>
                                  <span className="mt-1 block text-xs text-slate-500">
                                    {new Date(item.attemptedAt).toLocaleString('vi-VN', {
                                      day: '2-digit',
                                      month: '2-digit',
                                      year: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                  <p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
                    Phạm vi: {analyticsScope}
                  </p>
                </section>
              )}
            </div>
          </section>

          {analytics && atRiskStudents.length > 0 && (
            <section id="student-monitoring" className="scroll-mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-col justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center">
                <div className="flex items-start gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-700">
                    <MdOutlineRateReview aria-hidden="true" className="text-xl" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-slate-900">Sinh viên cần theo dõi</h2>
                      <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                        {studentsWithMoreThanFiveAbsences.length} trường hợp
                      </span>
                    </div>
                    <p className="mt-0.5 text-sm text-slate-500">
                      Các trường hợp có số buổi vắng đáng chú ý theo thống kê hiện tại
                    </p>
                  </div>
                </div>
                <label className="relative w-full sm:max-w-xs">
                  <span className="sr-only">Tìm kiếm sinh viên cần theo dõi</span>
                  <MdSearch aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-400" />
                  <input
                    type="search"
                    value={riskSearch}
                    onChange={(event) => {
                      setRiskSearch(event.target.value);
                    }}
                    placeholder="Tìm tên hoặc mã sinh viên"
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  />
                </label>
              </div>

              {filteredAtRiskStudents.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-slate-500">
                  {riskSearch.trim()
                    ? 'Không tìm thấy sinh viên phù hợp.'
                    : 'Chưa có sinh viên vắng trên 5 buổi.'}
                </p>
              ) : (
                <div
                  role="region"
                  aria-label="Danh sách sinh viên vắng trên 5 buổi, cuộn dọc"
                  tabIndex={0}
                  className="h-[560px] overflow-x-auto overflow-y-scroll"
                >
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="sticky top-0 z-10 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-3">Sinh viên</th>
                        <th className="px-5 py-3">Số buổi vắng</th>
                        <th className="px-5 py-3">Chuyên cần</th>
                        <th className="px-5 py-3 text-right">Mức theo dõi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredAtRiskStudents.map((student) => {
                        const attendanceTone = student.attendanceRate < 50
                          ? 'bg-rose-50 text-rose-700'
                          : student.attendanceRate < 75
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-blue-50 text-blue-700';
                        return (
                          <tr key={student.userId} className="transition-colors hover:bg-slate-50">
                            <td className="px-5 py-3.5">
                              <p className="font-semibold text-slate-900">{student.fullname}</p>
                              <p className="mt-0.5 font-mono text-xs text-slate-500">{student.userCode}</p>
                            </td>
                            <td className="px-5 py-3.5 font-medium text-slate-700">
                              {student.absentCount} / {student.totalSessions}
                            </td>
                            <td className="px-5 py-3.5">
                              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${attendanceTone}`}>
                                {student.attendanceRate}%
                              </span>
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800">
                                Cần chú ý
                                <span aria-hidden="true">●</span>
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          <section id="attendance-sessions" aria-label="Phiên điểm danh gần đây" className="scroll-mt-4 space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Phiên điểm danh gần đây</h2>
                <p className="mt-0.5 text-sm text-slate-500">Theo dõi và quản lý các phiên điểm danh GPS</p>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(true)}
                className="inline-flex h-10 items-center rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
              >
                + Tạo phiên mới
              </button>
            </div>
            <SessionTable
              sessions={sessions}
              isLoading={isLoading}
              error={sessionsError}
              onRetry={reloadSessions}
              onDelete={deleteSession}
              onCloseSession={closeSession}
              onCreateNew={() => setIsCreateModalOpen(true)}
            />
          </section>
        </div>

        <CreateSessionModal
          isOpen={isCreateModalOpen}
          onClose={() => setIsCreateModalOpen(false)}
          onSubmitSuccess={async (data, lecturerGps) => {
            const created = await createSession(data);
            if (lecturerGps) {
              try {
                const verification = await attendanceSessionsApi.verifyLecturerLocation(
                  created.id,
                  lecturerGps,
                );
                if (verification.status === 'WARNING') {
                  toast.warning(`GPS giảng viên: WARNING (${verification.distanceMeters.toFixed(1)}m); session vẫn dùng tâm Building cố định.`);
                } else {
                  toast.success(`GPS giảng viên PASS (${verification.distanceMeters.toFixed(1)}m từ tâm Building).`);
                }
              } catch {
                toast.warning('Không lưu được xác minh GPS giảng viên; tâm session không bị thay đổi.');
              }
            }
            setIsCreateModalOpen(false);
          }}
        />
      </main>
    </div>
  );
};

export default DashboardPage;
