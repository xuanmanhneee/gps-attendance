import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  MdAdd,
  MdArrowBack,
  MdDownload,
  MdPlayArrow,
  MdStop,
  MdUpdate,
} from 'react-icons/md';
import { toast } from 'react-toastify';
import DashboardSidebar from '../components/DashboardSidebar';
import { ConfirmModal } from '../components/ConfirmModal';
import { CreateSessionModal } from '../components/CreateSessionModal';
import { SectionDevicesPanel } from '../components/SectionDevicesPanel';
import { Pagination } from '../components/Pagination';
import { attendanceSessionsApi } from '../api/attendance-sessions.api';
import { courseSectionsApi } from '../api/course-sections.api';
import type {
  CourseSectionAttendanceOverview,
} from '../api/course-sections.api';
import { deviceTrustApi } from '../api/device-trust.api';
import { exportSectionAttendanceToExcel } from '../utils/export-section-attendance-to-excel';
import { exportSectionAttendanceToMoodleCsv } from '../utils/export-section-attendance-to-moodle-csv';
import type { SectionDevicesResponse } from '../api/device-trust.api';
import type { TeachingSectionOption } from '../api/attendance-sessions.api';
import { useAuth } from '../hooks/useAuth';
import { useAttendanceSessions } from '../hooks/useAttendanceSessions';

type CourseTab = 'students' | 'sessions' | 'devices';
type SessionQuickAction = 'open' | 'extend' | 'close';

const PAGE_SIZE = 10;
const SESSION_EXTENSION_MS = 10 * 60 * 1000;

const normalizeSearchText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim();

const sessionLabels: Record<string, string> = {
  draft: 'Bản nháp',
  pending: 'Sắp diễn ra',
  open: 'Đang diễn ra',
  closed: 'Đã kết thúc',
  cancelled: 'Đã hủy',
};

const deviceLabels: Record<string, string> = {
  TRUSTED: 'Tin cậy',
  UNVERIFIED: 'Chưa xác minh',
  BLOCKED: 'Đã khóa',
  PENDING: 'Chờ duyệt',
};

const MyCoursesPage = () => {
  const navigate = useNavigate();
  const { sectionId: sectionIdParam } = useParams<{ sectionId?: string }>();
  const { user, logout } = useAuth();
  const { createSession } = useAttendanceSessions();
  const [sections, setSections] = useState<TeachingSectionOption[]>([]);
  const [isLoadingSections, setIsLoadingSections] = useState(true);
  const [sectionsError, setSectionsError] = useState<string | null>(null);
  const [overview, setOverview] =
    useState<CourseSectionAttendanceOverview | null>(null);
  const [devices, setDevices] = useState<SectionDevicesResponse | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<CourseTab>('students');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isExportingAttendance, setIsExportingAttendance] = useState(false);
  const [pendingSessionAction, setPendingSessionAction] = useState<{
    sessionId: number;
    action: SessionQuickAction;
  } | null>(null);
  const [isSessionActionSubmitting, setIsSessionActionSubmitting] =
    useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [studentPage, setStudentPage] = useState(1);
  const [sessionPage, setSessionPage] = useState(1);
  const [studentSearch, setStudentSearch] = useState('');
  const [sessionSearch, setSessionSearch] = useState('');
  const studentsListRef = useRef<HTMLDivElement>(null);
  const sessionsListRef = useRef<HTMLDivElement>(null);
  const sectionId = Number(sectionIdParam);
  const selectedSection = sections.find(({ id }) => id === sectionId);
  const filteredStudents = useMemo(() => {
    const query = normalizeSearchText(studentSearch);
    return (overview?.students ?? []).filter(
      (student) =>
        !query ||
        normalizeSearchText(`${student.code} ${student.fullname}`).includes(
          query,
        ),
    );
  }, [overview?.students, studentSearch]);
  const filteredSessions = useMemo(() => {
    const query = normalizeSearchText(sessionSearch);
    return (overview?.sessions ?? []).filter((session) => {
      const sessionDate = new Date(session.openAt).toLocaleString('vi-VN');
      const searchableText = [
        session.title,
        session.status,
        sessionLabels[session.status] ?? session.status,
        sessionDate,
      ].join(' ');
      return !query || normalizeSearchText(searchableText).includes(query);
    });
  }, [overview?.sessions, sessionSearch]);
  const studentPageCount = Math.max(
    1,
    Math.ceil(filteredStudents.length / PAGE_SIZE),
  );
  const sessionPageCount = Math.max(
    1,
    Math.ceil(filteredSessions.length / PAGE_SIZE),
  );
  const currentStudentPage = Math.min(studentPage, studentPageCount);
  const currentSessionPage = Math.min(sessionPage, sessionPageCount);
  const visibleStudents = filteredStudents.slice(
    (currentStudentPage - 1) * PAGE_SIZE,
    currentStudentPage * PAGE_SIZE,
  );
  const visibleSessions = filteredSessions.slice(
    (currentSessionPage - 1) * PAGE_SIZE,
    currentSessionPage * PAGE_SIZE,
  );

  const exportAttendance = async () => {
    if (!selectedSection || isExportingAttendance) return;
    setIsExportingAttendance(true);
    try {
      const matrix = await courseSectionsApi.getAttendanceMatrix(sectionId);
      exportSectionAttendanceToExcel(matrix);
      toast.success('Đã xuất bảng điểm danh học kỳ.');
    } catch (error) {
      console.error('Lỗi khi xuất bảng điểm danh học kỳ:', error);
      toast.error(
        error instanceof Error
          ? error.message
          : 'Không thể xuất bảng điểm danh học kỳ.',
      );
    } finally {
      setIsExportingAttendance(false);
    }
  };

  const exportMoodleCsv = async () => {
    if (!selectedSection || isExportingAttendance) return;
    setIsExportingAttendance(true);
    try {
      const matrix = await courseSectionsApi.getAttendanceMatrix(sectionId);
      exportSectionAttendanceToMoodleCsv(matrix);
      toast.success('Đã xuất CSV chuẩn Moodle Gradebook.');
    } catch (error) {
      console.error('Lỗi khi xuất CSV Moodle:', error);
      toast.error(
        error instanceof Error
          ? error.message
          : 'Không thể xuất CSV chuẩn Moodle Gradebook.',
      );
    } finally {
      setIsExportingAttendance(false);
    }
  };

  useEffect(() => {
    let active = true;
    setIsLoadingSections(true);
    courseSectionsApi
      .list()
      .then((data) => {
        if (active) {
          setSections(data);
          setSectionsError(null);
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message =
          error instanceof Error ? error.message : 'Không tải được lớp được phân công.';
        setSectionsError(message);
      })
      .finally(() => {
        if (active) setIsLoadingSections(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!Number.isSafeInteger(sectionId) || sectionId < 1) {
      setOverview(null);
      setDevices(null);
      setDetailError(null);
      return;
    }

    let active = true;
    setIsLoadingDetail(true);
    setDetailError(null);
    Promise.all([
      courseSectionsApi.getAttendanceOverview(sectionId),
      deviceTrustApi.listSectionDevices(sectionId),
    ])
      .then(([sectionOverview, sectionDevices]) => {
        if (!active) return;
        setOverview(sectionOverview);
        setDevices(sectionDevices);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setDetailError(
          error instanceof Error
            ? error.message
            : 'Không tải được thông tin lớp học phần.',
        );
      })
      .finally(() => {
        if (active) setIsLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [refreshVersion, sectionId]);

  const deviceStatusByStudent = useMemo(
    () =>
      new Map(
        (devices?.students ?? []).map((student) => [
          student.userId,
          student.latestBindingRequest?.status === 'PENDING'
            ? 'PENDING'
            : (student.devices[0]?.trustStatus ?? 'UNREGISTERED'),
        ]),
      ),
    [devices],
  );

  const handleLogout = () => {
    void logout();
    navigate('/login', { replace: true });
  };

  const handleCreateSession = async (
    data: Parameters<typeof createSession>[0],
    lecturerGps?: { latitude: number; longitude: number; accuracy: number; timestamp: string },
  ) => {
    const created = await createSession(data);
    if (lecturerGps) {
      try {
        const verification = await attendanceSessionsApi.verifyLecturerLocation(
          created.id,
          lecturerGps,
        );
        if (verification.status === 'WARNING') {
          toast.warning(
            `GPS giảng viên: WARNING (${verification.distanceMeters.toFixed(1)}m); phiên vẫn dùng tâm Building cố định.`,
          );
        }
      } catch {
        toast.warning(
          'Không lưu được xác minh GPS giảng viên; tâm phiên không bị thay đổi.',
        );
      }
    }
    setRefreshVersion((value) => value + 1);
  };

  const handleSessionQuickAction = async () => {
    if (!pendingSessionAction || !overview || isSessionActionSubmitting) return;
    const session = overview.sessions.find(
      ({ id }) => id === pendingSessionAction.sessionId,
    );
    if (!session) {
      setPendingSessionAction(null);
      return;
    }

    setIsSessionActionSubmitting(true);
    try {
      if (pendingSessionAction.action === 'open') {
        if (Date.parse(session.closeAt) <= Date.now()) {
          throw new Error(
            'Thời gian kết thúc đã qua; hãy chỉnh sửa thời gian phiên trước khi mở.',
          );
        }
        await attendanceSessionsApi.update(session.id, {
          openAt: new Date().toISOString(),
        });
        toast.success('Đã mở phiên điểm danh.');
      } else if (pendingSessionAction.action === 'extend') {
        const nextCloseAt = new Date(
          Date.parse(session.closeAt) + SESSION_EXTENSION_MS,
        );
        await attendanceSessionsApi.update(session.id, {
          closeAt: nextCloseAt.toISOString(),
        });
        toast.success('Đã gia hạn phiên thêm 10 phút.');
      } else {
        await attendanceSessionsApi.close(session.id);
        toast.success('Đã đóng phiên điểm danh.');
      }

      setPendingSessionAction(null);
      setRefreshVersion((value) => value + 1);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Không thể cập nhật phiên điểm danh.',
      );
    } finally {
      setIsSessionActionSubmitting(false);
    }
  };

  const totalAttendanceRecords = (overview?.students ?? []).reduce(
    (total, student) => total + student.totalRecords,
    0,
  );
  const totalAttendedRecords = (overview?.students ?? []).reduce(
    (total, student) =>
      total +
      student.presentCount +
      student.lateCount +
      student.excusedCount,
    0,
  );
  const averageAttendanceRate = totalAttendanceRecords
    ? Math.round((totalAttendedRecords / totalAttendanceRecords) * 100)
    : null;
  const openedSessionCount =
    overview?.sessions.filter(
      (session) => session.status === 'open' || session.status === 'closed',
    ).length ?? 0;
  const pendingDeviceRequestCount =
    devices?.students.filter(
      (student) => student.latestBindingRequest?.status === 'PENDING',
    ).length ?? null;

  const tabs: Array<{ id: CourseTab; label: string }> = [
    { id: 'students', label: 'Sinh viên' },
    { id: 'sessions', label: 'Buổi điểm danh' },
    {
      id: 'devices',
      label:
        pendingDeviceRequestCount && pendingDeviceRequestCount > 0
          ? `Thiết bị của lớp (${pendingDeviceRequestCount})`
          : 'Thiết bị của lớp',
    },
  ];

  return (
    <div className="flex h-dvh overflow-hidden bg-slate-50">
      <DashboardSidebar user={user} onLogout={handleLogout} />
      <main className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-7xl space-y-5">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
                Không gian giảng viên
              </p>
              <h1 className="mt-1 text-2xl font-bold text-slate-950">
                {selectedSection
                  ? `${selectedSection.course.code} — ${selectedSection.course.name}`
                  : 'Lớp tôi phụ trách'}
              </h1>
              {selectedSection && (
                <p className="mt-1 text-sm text-slate-600">
                  Lớp {selectedSection.code} · {selectedSection.term.name} ·{' '}
                  {selectedSection.activeEnrollmentCount} sinh viên
                </p>
              )}
            </div>
            <div className="flex gap-2">
              {selectedSection && (
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(true)}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-700 px-3 text-sm font-semibold text-white transition hover:bg-emerald-800"
                >
                  <MdAdd aria-hidden="true" />
                  Tạo buổi điểm danh
                </button>
              )}
              {selectedSection && (
                <button
                  type="button"
                  onClick={() => navigate('/my-courses')}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-700"
                >
                  <MdArrowBack aria-hidden="true" />
                  Danh sách lớp
                </button>
              )}
            </div>
          </header>

          {sectionsError && (
            <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
              {sectionsError}
            </p>
          )}

          {!sectionIdParam && (
            <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {isLoadingSections ? (
                <p className="text-sm text-slate-500">Đang tải lớp được phân công…</p>
              ) : sections.length === 0 ? (
                <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
                  Chưa có lớp học phần được phân công cho tài khoản này.
                </p>
              ) : (
                sections.map((section) => (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => {
                      setActiveTab('students');
                      setStudentPage(1);
                      setSessionPage(1);
                      setStudentSearch('');
                      setSessionSearch('');
                      navigate(`/my-courses/${section.id}`);
                    }}
                    className="rounded-xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-emerald-300 hover:shadow-md"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-xs font-semibold text-emerald-800">
                          {section.course.code} · {section.code}
                        </p>
                        <h2 className="mt-1 font-semibold text-slate-900">
                          {section.course.name}
                        </h2>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                          section.allowOrganizerDeviceTrust
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {section.allowOrganizerDeviceTrust
                          ? 'Được ủy quyền'
                          : 'Chỉ xem thiết bị'}
                      </span>
                    </div>
                    <p className="mt-3 text-sm text-slate-600">{section.term.name}</p>
                    <div className="mt-4 flex gap-5 border-t border-slate-100 pt-3 text-xs text-slate-500">
                      <span>{section.activeEnrollmentCount} sinh viên</span>
                      <span>{section.taughtSessionCount} buổi đã dạy</span>
                    </div>
                  </button>
                ))
              )}
            </section>
          )}

          {sectionIdParam && !selectedSection && !isLoadingSections && (
            <p role="alert" className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
              Lớp không tồn tại hoặc không được phân công cho tài khoản này.
            </p>
          )}

          {selectedSection && (
            <>
              {detailError && (
                <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">
                  {detailError}
                </p>
              )}
              {isLoadingDetail && !overview ? (
                <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                  Đang tải dữ liệu lớp…
                </p>
              ) : overview ? (
                <>
                  <section
                    aria-label="Tổng quan lớp học phần"
                    className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
                  >
                    <article className="rounded-xl border border-emerald-100 bg-white p-4 shadow-sm">
                      <p className="text-xs font-medium text-slate-500">
                        Tổng sinh viên
                      </p>
                      <p className="mt-1 text-2xl font-bold text-emerald-900">
                        {overview.students.length}
                      </p>
                    </article>
                    <article className="rounded-xl border border-emerald-100 bg-white p-4 shadow-sm">
                      <p className="text-xs font-medium text-slate-500">
                        Buổi đã mở / tổng số
                      </p>
                      <p className="mt-1 text-2xl font-bold text-emerald-900">
                        {openedSessionCount} / {overview.sessions.length}
                      </p>
                    </article>
                    <article className="rounded-xl border border-emerald-100 bg-white p-4 shadow-sm">
                      <p className="text-xs font-medium text-slate-500">
                        Chuyên cần toàn lớp
                      </p>
                      <p className="mt-1 text-2xl font-bold text-emerald-900">
                        {averageAttendanceRate === null
                          ? '—'
                          : `${averageAttendanceRate}%`}
                      </p>
                    </article>
                    <article className="rounded-xl border border-emerald-100 bg-white p-4 shadow-sm">
                      <p className="text-xs font-medium text-slate-500">
                        Yêu cầu thiết bị chờ duyệt
                      </p>
                      <p className="mt-1 text-2xl font-bold text-emerald-900">
                        {pendingDeviceRequestCount ?? '—'}
                      </p>
                    </article>
                  </section>
                  <div className="flex flex-wrap gap-2 border-b border-slate-200">
                    {tabs.map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`border-b-2 px-4 py-3 text-sm font-semibold ${
                          activeTab === tab.id
                            ? 'border-emerald-700 text-emerald-800'
                            : 'border-transparent text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {activeTab === 'students' && (
                    <section className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="block w-full sm:max-w-sm">
                          <span className="sr-only">
                            Tìm sinh viên theo mã số hoặc họ tên
                          </span>
                          <input
                            type="search"
                            value={studentSearch}
                            onChange={(event) => {
                              setStudentSearch(event.target.value);
                              setStudentPage(1);
                              studentsListRef.current?.scrollTo({ top: 0 });
                            }}
                            placeholder="Tìm MSSV hoặc họ tên..."
                            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                          />
                        </label>
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="text-xs text-slate-500">
                            {filteredStudents.length.toLocaleString('vi-VN')}{' '}
                            kết quả · 10 mục/trang
                          </span>
                          <button
                            type="button"
                            onClick={() => void exportAttendance()}
                            disabled={isExportingAttendance}
                            className="inline-flex h-10 items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <MdDownload aria-hidden="true" />
                            {isExportingAttendance
                              ? 'Đang xuất…'
                              : 'Xuất Excel học kỳ'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void exportMoodleCsv()}
                            disabled={isExportingAttendance}
                            className="inline-flex h-10 items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <MdDownload aria-hidden="true" />
                            {isExportingAttendance
                              ? 'Đang xuất…'
                              : 'Xuất CSV Moodle'}
                          </button>
                        </div>
                      </div>
                      <section className="rounded-xl border border-slate-200 bg-white">
                        <div
                          ref={studentsListRef}
                          className="max-h-[480px] overflow-auto overscroll-contain"
                        >
                          <table className="w-full min-w-[980px] text-left text-sm">
                            <thead className="sticky top-0 z-10 bg-slate-50 text-xs font-semibold text-slate-500">
                              <tr>
                                <th className="px-4 py-3">MSSV</th>
                                <th className="px-4 py-3">Họ tên</th>
                                <th className="px-4 py-3 text-center">Có mặt</th>
                                <th className="px-4 py-3 text-center">Đi trễ</th>
                                <th className="px-4 py-3 text-center">Vắng</th>
                                <th className="px-4 py-3 text-center">
                                  Tỷ lệ vắng
                                </th>
                                <th className="px-4 py-3">Thiết bị</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {visibleStudents.map((student) => {
                                const deviceStatus =
                                  deviceStatusByStudent.get(student.id) ??
                                  'UNREGISTERED';
                                return (
                                  <tr key={student.id}>
                                    <td className="px-4 py-3 font-mono">
                                      {student.code}
                                    </td>
                                    <td className="px-4 py-3 font-medium">
                                      {student.fullname}
                                    </td>
                                    <td className="px-4 py-3 text-center">
                                      {student.presentCount}
                                    </td>
                                    <td className="px-4 py-3 text-center">
                                      {student.lateCount}
                                    </td>
                                    <td className="px-4 py-3 text-center">
                                      {student.absentCount}
                                    </td>
                                    <td className="px-4 py-3 text-center">
                                      {student.absenceRate}%
                                    </td>
                                    <td className="px-4 py-3">
                                      {deviceStatus === 'UNREGISTERED'
                                        ? 'Chưa đăng ký'
                                        : deviceLabels[deviceStatus] ??
                                          deviceStatus}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                          {filteredStudents.length === 0 && (
                            <p className="p-6 text-center text-sm text-slate-500">
                              {overview.students.length === 0
                                ? 'Lớp chưa có sinh viên ghi danh active.'
                                : 'Không tìm thấy sinh viên phù hợp.'}
                            </p>
                          )}
                        </div>
                        {filteredStudents.length > PAGE_SIZE && (
                          <div className="border-t border-slate-200 px-2">
                            <Pagination
                              currentPage={currentStudentPage}
                              totalPages={studentPageCount}
                              totalItems={filteredStudents.length}
                              pageSize={PAGE_SIZE}
                              onPageChange={(page) => {
                                setStudentPage(page);
                                studentsListRef.current?.scrollTo({ top: 0 });
                              }}
                            />
                          </div>
                        )}
                      </section>
                    </section>
                  )}

                  {activeTab === 'sessions' && (
                    <section className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-sm text-slate-600">
                          {overview.taughtSessionCount} buổi đã diễn ra
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="block w-full sm:max-w-sm">
                          <span className="sr-only">
                            Tìm buổi điểm danh theo tên, trạng thái hoặc ngày
                          </span>
                          <input
                            type="search"
                            value={sessionSearch}
                            onChange={(event) => {
                              setSessionSearch(event.target.value);
                              setSessionPage(1);
                              sessionsListRef.current?.scrollTo({ top: 0 });
                            }}
                            placeholder="Tìm buổi, trạng thái hoặc ngày..."
                            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                          />
                        </label>
                        <span className="text-xs text-slate-500">
                          {filteredSessions.length.toLocaleString('vi-VN')}{' '}
                          kết quả · 10 mục/trang
                        </span>
                      </div>
                      {overview.sessions.length === 0 ? (
                        <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
                          Lớp chưa có phiên điểm danh.
                        </p>
                      ) : (
                        <>
                          <div
                            ref={sessionsListRef}
                            className="max-h-[640px] space-y-3 overflow-y-auto overscroll-contain pr-2"
                          >
                            {visibleSessions.length > 0 ? (
                              visibleSessions.map((session) => (
                                <article
                                  key={session.id}
                                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      navigate(`/sessions/${session.id}`)
                                    }
                                    className="min-w-0 flex-1 text-left"
                                  >
                                    <span className="block font-semibold text-slate-900">
                                      {session.title}
                                    </span>
                                    <span className="mt-1 block text-xs text-slate-500">
                                      {new Date(session.openAt).toLocaleString(
                                        'vi-VN',
                                      )}
                                    </span>
                                    <span className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                                      <span>
                                        {sessionLabels[session.status] ??
                                          session.status}
                                      </span>
                                      <span>Có mặt {session.presentCount}</span>
                                      <span>Trễ {session.lateCount}</span>
                                      <span>Vắng {session.absentCount}</span>
                                    </span>
                                  </button>
                                  {(user?.role === 'admin' ||
                                    session.createdByCode === user?.code) && (
                                    <div className="flex flex-wrap items-center gap-2">
                                      {session.status === 'pending' && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setPendingSessionAction({
                                              sessionId: session.id,
                                              action: 'open',
                                            })
                                          }
                                          className="inline-flex items-center gap-1 rounded-md border border-emerald-200 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                                        >
                                          <MdPlayArrow aria-hidden="true" />
                                          Mở ngay
                                        </button>
                                      )}
                                      {session.status === 'open' && (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setPendingSessionAction({
                                                sessionId: session.id,
                                                action: 'extend',
                                              })
                                            }
                                            className="inline-flex items-center gap-1 rounded-md border border-amber-200 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50"
                                          >
                                            <MdUpdate aria-hidden="true" />
                                            Gia hạn 10 phút
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setPendingSessionAction({
                                                sessionId: session.id,
                                                action: 'close',
                                              })
                                            }
                                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                                          >
                                            <MdStop aria-hidden="true" />
                                            Đóng phiên
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  )}
                                </article>
                              ))
                            ) : (
                              <p className="rounded-xl border border-slate-200 bg-white p-5 text-center text-sm text-slate-500">
                                Không tìm thấy buổi điểm danh phù hợp.
                              </p>
                            )}
                          </div>
                          {filteredSessions.length > PAGE_SIZE && (
                            <div className="rounded-xl border border-slate-200 bg-white px-2">
                              <Pagination
                                currentPage={currentSessionPage}
                                totalPages={sessionPageCount}
                                totalItems={filteredSessions.length}
                                pageSize={PAGE_SIZE}
                                onPageChange={(page) => {
                                  setSessionPage(page);
                                  sessionsListRef.current?.scrollTo({ top: 0 });
                                }}
                              />
                            </div>
                          )}
                        </>
                      )}
                    </section>
                  )}

                  {activeTab === 'devices' && (
                    <SectionDevicesPanel
                      sectionId={selectedSection.id}
                      sessionOpen={false}
                      actorRole={user?.role === 'admin' ? 'admin' : 'organizer'}
                    />
                  )}
                </>
              ) : null}
            </>
          )}
        </div>
        {pendingSessionAction && overview && (
          <ConfirmModal
            isOpen
            title={
              pendingSessionAction.action === 'open'
                ? 'Mở phiên điểm danh ngay?'
                : pendingSessionAction.action === 'extend'
                  ? 'Gia hạn phiên điểm danh?'
                  : 'Đóng phiên điểm danh?'
            }
            message={
              pendingSessionAction.action === 'open'
                ? 'Thời gian mở phiên sẽ được chuyển thành hiện tại.'
                : pendingSessionAction.action === 'extend'
                  ? 'Thời gian kết thúc sẽ được cộng thêm 10 phút.'
                  : 'Sinh viên sẽ không thể tiếp tục điểm danh sau khi phiên được đóng.'
            }
            confirmText={
              pendingSessionAction.action === 'open'
                ? 'Mở phiên'
                : pendingSessionAction.action === 'extend'
                  ? 'Gia hạn'
                  : 'Đóng phiên'
            }
            variant={pendingSessionAction.action === 'close' ? 'warning' : 'primary'}
            isLoading={isSessionActionSubmitting}
            onConfirm={handleSessionQuickAction}
            onClose={() => {
              if (!isSessionActionSubmitting) setPendingSessionAction(null);
            }}
          />
        )}
        {selectedSection && (
          <CreateSessionModal
            isOpen={isCreateOpen}
            onClose={() => setIsCreateOpen(false)}
            initialCourseSectionId={selectedSection.id}
            onSubmitSuccess={handleCreateSession}
          />
        )}
      </main>
    </div>
  );
};

export default MyCoursesPage;
