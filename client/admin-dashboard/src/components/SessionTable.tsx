import { useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type {
  AttendanceSessionResponse,
  SessionStatus,
} from '@gps-attendance/shared';

import { ConfirmModal } from './ConfirmModal';
import { Pagination } from './Pagination';
import { LoadingSkeleton } from './LoadingSkeleton';
import { EmptyState } from './EmptyState';
import { toast } from 'react-toastify';
import { ApiError } from '@gps-attendance/shared';
import { DataState } from './ui/DataState';
import { MdAccessTime, MdLocationOn, MdSearch } from 'react-icons/md';

interface SessionTableProps {
  sessions: AttendanceSessionResponse[];
  isLoading: boolean;
  error?: unknown | null;
  onRetry?: () => void;
  onDelete: (id: number) => Promise<void>;
  onCloseSession?: (id: number) => Promise<void>;
  onCreateNew?: () => void;
}

type StatusFilter = 'all' | SessionStatus;

const statusBadge: Record<SessionStatus, string> = {
  open: 'bg-emerald-100 text-emerald-700',
  pending: 'bg-amber-100 text-amber-700',
  closed: 'bg-slate-100 text-slate-600',
  cancelled: 'bg-rose-100 text-rose-700',
};

const statusLabel: Record<SessionStatus, string> = {
  open: 'Đang diễn ra',
  pending: 'Sắp diễn ra',
  closed: 'Đã kết thúc',
  cancelled: 'Đã hủy',
};

const statusDot: Record<SessionStatus, string> = {
  open: 'bg-emerald-500',
  pending: 'bg-amber-500',
  closed: 'bg-slate-400',
  cancelled: 'bg-rose-500',
};

const PAGE_SIZE = 10;

const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  });

const formatDate = (iso: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(iso));

const getRoomLabel = (session: AttendanceSessionResponse) => {
  const room = session.location?.room;
  if (room) return `${room.code}${room.name !== room.code ? ` · ${room.name}` : ''}`;
  const building = session.location?.building;
  return building
    ? `${building.code} · ${building.name}`
    : 'Chưa gắn phòng học';
};

const SessionTable = ({
  sessions,
  isLoading,
  error,
  onRetry,
  onDelete,
  onCloseSession,
  onCreateNew,
}: SessionTableProps) => {
  const navigate = useNavigate();
  const [currentPage, setCurrentPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const sessionsListRef = useRef<HTMLDivElement>(null);
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [sessionToClose, setSessionToClose] =
    useState<AttendanceSessionResponse | null>(null);
  const [sessionToDelete, setSessionToDelete] =
    useState<AttendanceSessionResponse | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const filteredSessions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('vi');
    return [...sessions]
      .filter(
        (session) =>
          (statusFilter === 'all' || session.status === statusFilter) &&
          (!query ||
            [
              session.title,
              session.courseSection?.code,
              session.courseSection?.course.code,
              session.courseSection?.course.name,
              session.location?.room?.code,
              session.location?.room?.name,
              session.location?.building?.code,
              session.location?.building?.name,
            ]
              .filter(Boolean)
              .some((value) =>
                value!.toLocaleLowerCase('vi').includes(query),
              )),
      )
      .sort(
        (left, right) =>
          Date.parse(right.openAt) - Date.parse(left.openAt),
      );
  }, [search, sessions, statusFilter]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <LoadingSkeleton type="card" count={3} />
      </div>
    );
  }

  if (error) {
    return (
      <DataState
        variant="error"
        title="Không thể tải danh sách phiên điểm danh"
        description="Hãy kiểm tra kết nối và thử tải lại."
        onRetry={onRetry}
        retryLabel="Thử lại"
      />
    );
  }

  if (sessions.length === 0) {
    return (
      <EmptyState
        title="Chưa có phiên điểm danh nào"
        description="Tạo phiên mới để cấu hình lớp học, thời gian và xác minh vị trí."
        actionLabel={onCreateNew ? '+ Tạo phiên mới' : undefined}
        onAction={onCreateNew}
      />
    );
  }

  const totalPages = Math.ceil(filteredSessions.length / PAGE_SIZE);
  const safeCurrentPage = Math.min(
    Math.max(currentPage, 1),
    Math.max(totalPages, 1),
  );
  const startIndex = (safeCurrentPage - 1) * PAGE_SIZE;
  const pagedSessions = filteredSessions.slice(
    startIndex,
    startIndex + PAGE_SIZE,
  );
  const sessionsByDate = pagedSessions.reduce<
    Record<string, AttendanceSessionResponse[]>
  >((groups, session) => {
    const date = formatDate(session.openAt);
    (groups[date] ??= []).push(session);
    return groups;
  }, {});

  const openDeleteDialog = (session: AttendanceSessionResponse) => {
    setOpenMenuId(null);
    setDeleteConfirmation('');
    setSessionToDelete(session);
  };

  const handleDelete = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!sessionToDelete || deleteConfirmation.trim().toUpperCase() !== 'XOA') {
      return;
    }

    setIsSubmitting(true);
    try {
      await onDelete(sessionToDelete.id);
      toast.success('Đã xóa phiên điểm danh.');
      setSessionToDelete(null);
    } catch (deleteError) {
      toast.error(
        deleteError instanceof ApiError && deleteError.status === 429
          ? 'Bạn thao tác quá nhanh. Vui lòng đợi một chút rồi thử lại.'
          : deleteError instanceof Error
            ? deleteError.message
            : 'Không xóa được phiên điểm danh.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = async () => {
    if (!sessionToClose || !onCloseSession) return;
    setIsSubmitting(true);
    try {
      await onCloseSession(sessionToClose.id);
      toast.success('Đã đóng phiên điểm danh.');
      setSessionToClose(null);
    } catch (closeError) {
      toast.error(
        closeError instanceof ApiError && closeError.status === 429
          ? 'Bạn thao tác quá nhanh. Vui lòng đợi một chút rồi thử lại.'
          : closeError instanceof Error
            ? closeError.message
            : 'Không đóng được phiên điểm danh.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const statusFilters: Array<{ value: StatusFilter; label: string }> = [
    { value: 'all', label: 'Tất cả' },
    { value: 'open', label: 'Đang diễn ra' },
    { value: 'pending', label: 'Sắp diễn ra' },
    { value: 'closed', label: 'Đã kết thúc' },
    { value: 'cancelled', label: 'Đã hủy' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Lọc phiên điểm danh theo trạng thái"
          className="flex flex-wrap gap-1.5"
        >
          {statusFilters.map((filter) => {
            const count =
              filter.value === 'all'
                ? sessions.length
                : sessions.filter((session) => session.status === filter.value)
                    .length;
            const selected = statusFilter === filter.value;
            return (
              <button
                key={filter.value}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  setStatusFilter(filter.value);
                  setCurrentPage(1);
                  sessionsListRef.current?.scrollTo({ top: 0 });
                }}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                  selected
                    ? 'border-emerald-800 bg-emerald-800 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-800'
                }`}
              >
                {filter.label} ({count})
              </button>
            );
          })}
        </div>
        <label className="relative w-full sm:max-w-xs">
          <span className="sr-only">Tìm theo lớp, môn hoặc phòng</span>
          <MdSearch
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-lg text-slate-400"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setCurrentPage(1);
              sessionsListRef.current?.scrollTo({ top: 0 });
            }}
            placeholder="Tìm theo lớp, môn, phòng…"
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
          />
        </label>
      </div>

      {filteredSessions.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white px-5 py-8 text-center text-sm text-slate-500">
          Không có phiên nào phù hợp với bộ lọc.
        </p>
      ) : (
        <div className="space-y-5">
          <div
            ref={sessionsListRef}
            className="max-h-[640px] space-y-5 overflow-y-auto overscroll-contain pr-2"
          >
            {Object.entries(sessionsByDate).map(([date, dateSessions]) => (
              <section key={date} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 rounded-full bg-emerald-700"
                    />
                    <h3 className="text-sm font-bold text-slate-800">
                      Ngày {date}
                    </h3>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                    {dateSessions.length} phiên
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {dateSessions.map((session) => {
                    const courseSection = session.courseSection;
                    const courseTitle = courseSection
                      ? `${courseSection.course.code} · ${courseSection.course.name}`
                      : session.title;
                    const roomLabel = getRoomLabel(session);

                    return (
                      <article
                        key={session.id}
                        role="link"
                        tabIndex={0}
                        aria-label={`Xem chi tiết phiên ${courseTitle}`}
                        onClick={() => navigate(`/sessions/${session.id}`)}
                        onKeyDown={(event) => {
                          if (
                            event.target === event.currentTarget &&
                            (event.key === 'Enter' || event.key === ' ')
                          ) {
                            event.preventDefault();
                            navigate(`/sessions/${session.id}`);
                          }
                        }}
                        className="flex min-h-40 cursor-pointer flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-emerald-400 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h4
                                className="line-clamp-2 text-sm font-bold text-slate-900"
                                title={courseTitle}
                              >
                                {courseTitle}
                              </h4>
                              {courseSection && (
                                <p className="mt-0.5 text-xs font-medium text-slate-500">
                                  Lớp {courseSection.code}
                                </p>
                              )}
                              {courseSection && session.title !== courseTitle && (
                                <p
                                  className="mt-1 truncate text-xs text-slate-600"
                                  title={session.title}
                                >
                                  {session.title}
                                </p>
                              )}
                            </div>
                            <span
                              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-semibold ${statusBadge[session.status]}`}
                            >
                              <span
                                aria-hidden="true"
                                className={`h-1.5 w-1.5 rounded-full ${statusDot[session.status]}`}
                              />
                              {statusLabel[session.status]}
                            </span>
                          </div>

                          <div className="mt-3 space-y-1.5 text-xs text-slate-600">
                            <p className="flex items-center gap-1.5">
                              <MdAccessTime
                                aria-hidden="true"
                                className="shrink-0 text-slate-400"
                              />
                              {formatTime(session.openAt)} –{' '}
                              {formatTime(session.closeAt)}
                            </p>
                            <p className="flex items-center gap-1.5">
                              <MdLocationOn
                                aria-hidden="true"
                                className="shrink-0 text-slate-400"
                              />
                              <span
                                className="min-w-0 truncate"
                                title={roomLabel}
                              >
                                {roomLabel}
                              </span>
                              <span className="shrink-0 text-slate-400">·</span>
                              <span className="shrink-0 font-semibold text-emerald-800">
                                {session.radius} m
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              navigate(`/sessions/${session.id}`);
                            }}
                            className="rounded-lg border border-emerald-700 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                          >
                            Chi tiết
                          </button>
                          <div
                            className="relative"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <button
                              type="button"
                              aria-label={`Thao tác phiên ${session.title}`}
                              aria-expanded={openMenuId === session.id}
                              onClick={(event) => {
                                event.stopPropagation();
                                setOpenMenuId((current) =>
                                  current === session.id ? null : session.id,
                                );
                              }}
                              className="grid h-8 w-8 place-items-center rounded-lg text-lg font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                            >
                              ⋮
                            </button>
                            {openMenuId === session.id && (
                              <div className="absolute right-0 top-full z-30 mt-1 min-w-36 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
                                {session.status === 'open' &&
                                  onCloseSession && (
                                    <button
                                      type="button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        setOpenMenuId(null);
                                        setSessionToClose(session);
                                      }}
                                      className="block w-full rounded px-3 py-2 text-left text-xs font-medium text-amber-800 hover:bg-amber-50"
                                    >
                                      Đóng phiên
                                    </button>
                                  )}
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    openDeleteDialog(session);
                                  }}
                                  className="block w-full rounded px-3 py-2 text-left text-xs font-medium text-rose-700 hover:bg-rose-50"
                                >
                                  Xóa phiên…
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
          <Pagination
            currentPage={safeCurrentPage}
            totalPages={totalPages}
            totalItems={filteredSessions.length}
            pageSize={PAGE_SIZE}
            onPageChange={(page) => {
              setCurrentPage(page);
              sessionsListRef.current?.scrollTo({ top: 0 });
            }}
          />
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(sessionToClose)}
        title="Xác nhận kết thúc phiên điểm danh"
        message={`Bạn có chắc chắn muốn đóng phiên "${sessionToClose?.title}" ngay bây giờ? Sinh viên sẽ không thể tiếp tục gửi yêu cầu điểm danh cho phiên này.`}
        confirmText="Đóng phiên ngay"
        cancelText="Hủy bỏ"
        variant="warning"
        isLoading={isSubmitting}
        onConfirm={handleClose}
        onClose={() => !isSubmitting && setSessionToClose(null)}
      />

      {sessionToDelete && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-session-title"
          onClick={() => !isSubmitting && setSessionToDelete(null)}
        >
          <form
            onSubmit={(event) => void handleDelete(event)}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
          >
            <h2
              id="delete-session-title"
              className="text-lg font-bold text-rose-800"
            >
              Xóa vĩnh viễn phiên điểm danh?
            </h2>
            <p className="mt-3 text-sm text-slate-700">
              Phiên <strong>“{sessionToDelete.title}”</strong> cùng toàn bộ bản
              ghi điểm danh và nhật ký kiểm toán liên quan sẽ bị xóa vĩnh viễn.
              Thao tác này không thể khôi phục.
            </p>
            <label className="mt-4 block text-sm font-medium text-slate-700">
              Nhập <code className="rounded bg-rose-50 px-1.5 py-0.5">XOA</code>{' '}
              để xác nhận
              <input
                autoComplete="off"
                value={deleteConfirmation}
                onChange={(event) =>
                  setDeleteConfirmation(event.target.value)
                }
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-100"
              />
            </label>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSessionToDelete(null)}
                disabled={isSubmitting}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={
                  isSubmitting ||
                  deleteConfirmation.trim().toUpperCase() !== 'XOA'
                }
                className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting ? 'Đang xóa…' : 'Xóa vĩnh viễn'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default SessionTable;
