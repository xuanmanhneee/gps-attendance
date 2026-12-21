import { useEffect, useState } from 'react';
import { MdClose, MdEventNote, MdRefresh } from 'react-icons/md';
import type {
  LecturerAttendanceAnalytics,
  StudentAttendanceHistoryItemDto,
} from '@gps-attendance/shared';

import { attendanceRecordsApi } from '../api/attendance-records.api';

type AtRiskStudent =
  LecturerAttendanceAnalytics['atRiskStudents'][number];

interface StudentAbsenceDetailsDialogProps {
  student: AtRiskStudent;
  onClose: () => void;
}

const SESSION_STATUS_LABELS: Record<
  StudentAttendanceHistoryItemDto['sessionStatus'],
  string
> = {
  open: 'Đang diễn ra',
  pending: 'Sắp diễn ra',
  closed: 'Đã kết thúc',
  cancelled: 'Đã hủy',
};

const formatSessionDate = (date: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(new Date(date));

export const StudentAbsenceDetailsDialog = ({
  student,
  onClose,
}: StudentAbsenceDetailsDialogProps) => {
  const [absences, setAbsences] = useState<
    StudentAttendanceHistoryItemDto[] | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  useEffect(() => {
    let isCurrent = true;

    attendanceRecordsApi
      .getStudentHistory(student.userId)
      .then((history) => {
        if (isCurrent) {
          setAbsences(history.filter((record) => record.status === 'absent'));
        }
      })
      .catch((cause: unknown) => {
        if (isCurrent) {
          setError(
            cause instanceof Error
              ? cause.message
              : 'Không thể tải lịch sử vắng của sinh viên.',
          );
        }
      })
      .finally(() => {
        if (isCurrent) setIsLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [retryCount, student.userId]);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="student-absence-dialog-title"
        className="flex max-h-[min(90vh,48rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <h2
              id="student-absence-dialog-title"
              className="text-lg font-semibold text-slate-900"
            >
              Các buổi vắng của sinh viên
            </h2>
            <p className="mt-1 truncate text-sm font-medium text-slate-800">
              {student.fullname}
              <span className="ml-2 font-mono text-xs font-normal text-slate-500">
                {student.userCode}
              </span>
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {student.absentCount} bản ghi Vắng theo thống kê hiện tại
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            aria-label="Đóng chi tiết buổi vắng"
          >
            <MdClose aria-hidden="true" className="text-xl" />
          </button>
        </header>

        <div className="min-h-0 overflow-y-auto p-5">
          {isLoading ? (
            <div
              role="status"
              className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500"
            >
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
              Đang tải lịch sử điểm danh...
            </div>
          ) : error ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
            >
              <p>{error}</p>
              <button
                type="button"
                onClick={() => {
                  setIsLoading(true);
                  setError(null);
                  setRetryCount((count) => count + 1);
                }}
                className="mt-3 inline-flex items-center gap-2 rounded-lg border border-rose-300 bg-white px-3 py-2 font-medium text-rose-800 hover:bg-rose-100"
              >
                <MdRefresh aria-hidden="true" />
                Thử tải lại
              </button>
            </div>
          ) : absences?.length ? (
            <ol className="space-y-3">
              {absences.map((absence) => (
                <li
                  key={absence.id}
                  className="flex gap-3 rounded-xl border border-slate-200 p-4"
                >
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-rose-50 text-rose-700">
                    <MdEventNote aria-hidden="true" className="text-xl" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-slate-900">
                      {absence.sessionTitle}
                    </h3>
                    <p className="mt-1 text-sm text-slate-600">
                      {formatSessionDate(absence.openAt)}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700">
                        Vắng
                      </span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                        {SESSION_STATUS_LABELS[absence.sessionStatus]}
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-8 text-center text-sm text-amber-900">
              Không tìm thấy bản ghi Vắng trong lịch sử chi tiết. Có thể dữ liệu
              thống kê vừa được cập nhật; hãy tải lại trang.
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
