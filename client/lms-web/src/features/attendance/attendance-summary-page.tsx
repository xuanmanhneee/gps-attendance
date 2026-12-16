import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  FiAlertTriangle,
  FiArrowLeft,
  FiBell,
  FiCheckCircle,
  FiDownload,
  FiSave,
  FiSlash,
  FiUserX,
} from 'react-icons/fi';
import { Link, useParams } from 'react-router-dom';
import '../admin/admin-page.css';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import { Badge } from '../../components/ui/badge';
import { ComponentCard } from '../../components/ui/component-card';
import { PageBreadcrumb } from '../../components/ui/page-breadcrumb';
import type {
  AttendanceSummary,
  AttendanceWarningStatus,
  LmsNotification,
} from '../../types';

type GradeDraft = {
  attendanceScore: string;
  midtermScore: string;
  finalExamScore: string;
};

function computePreview(draft?: GradeDraft): {
  finalScore: number | null;
  letter: string | null;
} {
  if (
    !draft ||
    draft.attendanceScore === '' ||
    draft.midtermScore === '' ||
    draft.finalExamScore === ''
  ) {
    return { finalScore: null, letter: null };
  }
  const cc = Number(draft.attendanceScore);
  const gk = Number(draft.midtermScore);
  const ck = Number(draft.finalExamScore);
  if (![cc, gk, ck].every((n) => Number.isFinite(n) && n >= 0 && n <= 10)) {
    return { finalScore: null, letter: null };
  }
  const finalScore = Math.round((cc * 0.1 + gk * 0.3 + ck * 0.6) * 10) / 10;
  const letter =
    finalScore >= 8.5
      ? 'A'
      : finalScore >= 8.0
        ? 'B+'
        : finalScore >= 7.0
          ? 'B'
          : finalScore >= 6.5
            ? 'C+'
            : finalScore >= 5.5
              ? 'C'
              : finalScore >= 5.0
                ? 'D+'
                : finalScore >= 4.0
                  ? 'D'
                  : 'F';
  return { finalScore, letter };
}

function gradeBadgeColor(letter: string | null) {
  if (!letter) return 'light' as const;
  if (letter === 'A' || letter === 'B+') return 'success' as const;
  if (letter === 'B' || letter === 'C+') return 'info' as const;
  if (letter === 'F') return 'error' as const;
  return 'warning' as const;
}

function warningBadge(status: AttendanceWarningStatus) {
  if (status === 'exam_banned') {
    return <Badge color="error">Cấm thi (&gt;20%)</Badge>;
  }
  if (status === 'warning') {
    return <Badge color="warning">Cảnh cáo (hết tiết an toàn)</Badge>;
  }
  return <Badge color="success">An toàn</Badge>;
}

function emailStatusMeta(status: LmsNotification['emailStatus']) {
  if (status === 'sent') return { text: 'Đã gửi email', color: 'success' as const };
  if (status === 'simulated')
    return { text: 'Email (mô phỏng)', color: 'info' as const };
  if (status === 'failed')
    return { text: 'Gửi email lỗi', color: 'error' as const };
  return { text: 'Chưa có email', color: 'warning' as const };
}

export function AttendanceSummaryPage() {
  const classId = Number(useParams().classId);
  const [summary, setSummary] = useState<AttendanceSummary | null>(null);
  const [notifications, setNotifications] = useState<LmsNotification[]>([]);
  const [drafts, setDrafts] = useState<Record<string, GradeDraft>>({});
  const [error, setError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [dispatchMessage, setDispatchMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [loading, setLoading] = useState(true);

  function syncDrafts(data: AttendanceSummary) {
    setDrafts(
      Object.fromEntries(
        data.students.map((student) => [
          student.code,
          {
            attendanceScore: String(student.attendanceScore),
            midtermScore:
              student.midtermScore === null ? '' : String(student.midtermScore),
            finalExamScore:
              student.finalExamScore === null
                ? ''
                : String(student.finalExamScore),
          },
        ]),
      ),
    );
  }

  function load() {
    setLoading(true);
    setError('');
    Promise.all([
      lmsApi.attendanceSummary(classId),
      lmsApi.classNotifications(classId),
    ])
      .then(([data, logs]) => {
        setSummary(data);
        setNotifications(logs);
        syncDrafts(data);
      })
      .catch((reason) =>
        setError(
          reason instanceof Error ? reason.message : 'Không thể tải báo cáo',
        ),
      )
      .finally(() => setLoading(false));
  }

  useEffect(load, [classId]);

  const totals = useMemo(() => {
    if (!summary) return null;
    const warningCount = summary.students.filter(
      (s) => s.warningStatus === 'warning',
    ).length;
    const bannedCount = summary.students.filter(
      (s) => s.warningStatus === 'exam_banned',
    ).length;
    const base = summary.students.reduce(
      (result, student) => ({
        present: result.present + student.presentCount,
        late: result.late + student.lateCount,
        absent: result.absent + student.absentCount,
        excused: result.excused + student.excusedCount,
      }),
      { present: 0, late: 0, absent: 0, excused: 0 },
    );
    return { ...base, warningCount, bannedCount };
  }, [summary]);

  function updateField(
    studentCode: string,
    field: keyof GradeDraft,
    value: string,
  ) {
    setSaveMessage('');
    setDrafts((current) => ({
      ...current,
      [studentCode]: {
        ...current[studentCode],
        [field]: value,
      },
    }));
  }

  async function handleSaveGrades(event: FormEvent) {
    event.preventDefault();
    if (!summary) return;
    setSaving(true);
    setError('');
    setSaveMessage('');
    try {
      const payload = summary.students.map((student) => {
        const draft = drafts[student.code];
        return {
          studentCode: student.code,
          attendanceScore:
            draft?.attendanceScore === '' ? null : Number(draft.attendanceScore),
          midtermScore:
            draft?.midtermScore === '' ? null : Number(draft.midtermScore),
          finalExamScore:
            draft?.finalExamScore === '' ? null : Number(draft.finalExamScore),
        };
      });
      const updated = await lmsApi.saveGrades(classId, payload);
      setSummary(updated);
      syncDrafts(updated);
      setSaveMessage('Đã lưu bảng điểm chuyên cần và điểm tổng kết.');
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Không thể lưu bảng điểm.',
      );
    } finally {
      setSaving(false);
    }
  }

  function handleExportCsv() {
    if (!summary) return;
    const escapeCell = (val: unknown) => {
      const str = String(val ?? '');
      return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const header = [
      'Mã SV',
      'Họ và tên',
      'Tiết vắng',
      'Tổng tiết',
      'Tỷ lệ vắng (%)',
      'Cảnh báo',
      'Điểm CC (10%)',
      'Giữa kỳ (30%)',
      'Cuối kỳ (60%)',
      'Tổng kết',
      'Điểm chữ',
    ];
    const rows = summary.students.map((student) => {
      const draft = drafts[student.code];
      const preview = computePreview(draft);
      const finalScore = preview.finalScore ?? student.finalScore;
      const letter = preview.letter ?? student.letterGrade;
      const warnLabel =
        student.warningStatus === 'exam_banned'
          ? 'Cấm thi (>20%)'
          : student.warningStatus === 'warning'
            ? 'Cảnh cáo'
            : 'An toàn';
      return [
        student.code,
        student.fullname,
        student.absentPeriods,
        summary.totalPeriods,
        student.absentRate,
        warnLabel,
        draft?.attendanceScore ?? student.attendanceScore,
        draft?.midtermScore ?? student.midtermScore ?? '',
        draft?.finalExamScore ?? student.finalExamScore ?? '',
        finalScore ?? '',
        letter ?? '',
      ].map(escapeCell);
    });
    const csv = `\uFEFF${[header.map(escapeCell), ...rows]
      .map((line) => line.join(','))
      .join('\r\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bang-diem-${summary.class.code}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function handleDispatchWarnings(forceResend = false) {
    setDispatching(true);
    setError('');
    setDispatchMessage('');
    try {
      const result = await lmsApi.dispatchWarnings(classId, forceResend);
      setNotifications(result.notifications);
      setDispatchMessage(
        result.dispatched.length > 0
          ? `Đã gửi ${result.dispatched.length} thông báo cảnh cáo/cấm thi qua App & Email (bỏ qua ${result.skippedCount} thông báo đã gửi trước đó).`
          : `Không có cảnh báo mới cần gửi (${result.skippedCount} sinh viên đã được thông báo trước đó).`,
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Không thể gửi cảnh báo chuyên cần.',
      );
    } finally {
      setDispatching(false);
    }
  }

  if (loading)
    return (
      <AsyncState kind="loading" message="Đang tổng hợp dữ liệu điểm danh…" />
    );
  if (!summary || !totals)
    return (
      <AsyncState
        kind="error"
        message={error || 'Không có dữ liệu báo cáo'}
        onRetry={load}
      />
    );

  return (
    <div className="space-y-6">
      <PageBreadcrumb
        pageTitle="Điểm chuyên cần & Cảnh báo"
        crumbs={[
          { label: 'Tổng quan', to: '/' },
          { label: 'Lớp học phần', to: '/courses' },
          { label: summary.class.code, to: `/courses/${classId}` },
          { label: 'Báo cáo' },
        ]}
      />

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link className="back-link !mb-1" to={`/courses/${classId}`}>
            <FiArrowLeft className="h-4 w-4" /> Chi tiết lớp học phần
          </Link>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            <strong className="font-semibold text-gray-700 dark:text-gray-200">
              {summary.class.name}
            </strong>{' '}
            · {summary.totalPeriods} tiết ({summary.sessionPeriods} tiết/buổi) · Giới hạn nghỉ 20%: tối đa{' '}
            {summary.maxAllowedAbsentPeriods} tiết
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Badge color="success">Tự động cảnh báo đang bật</Badge>
          <button
            type="button"
            className="button button--secondary"
            onClick={handleExportCsv}
          >
            <FiDownload className="h-4 w-4" /> Xuất CSV bảng điểm
          </button>
          <button
            type="button"
            className="button button--secondary"
            disabled={dispatching}
            onClick={() => void handleDispatchWarnings(true)}
            title="Chỉ dùng khi demo để ép gửi lại cảnh báo ngay lập tức qua App & Email"
          >
            <FiBell className="h-4 w-4" />
            {dispatching
              ? 'Đang gửi thử…'
              : 'Test gửi lại cảnh báo (Demo)'}
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-success-50 text-success-600 dark:bg-success-500/15 dark:text-success-500">
              <FiCheckCircle className="h-5 w-5" />
            </div>
            <div>
              <b className="block text-2xl font-bold text-gray-800 dark:text-white/90">
                {totals.present}
              </b>
              <span className="text-xs text-gray-500 dark:text-gray-400">
                Lượt có mặt
              </span>
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300">
              <FiUserX className="h-5 w-5" />
            </div>
            <div>
              <b className="block text-2xl font-bold text-gray-800 dark:text-white/90">
                {totals.absent}
              </b>
              <span className="text-xs text-gray-500 dark:text-gray-400">
                Lượt vắng
              </span>
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-warning-50 text-warning-600 dark:bg-warning-500/15 dark:text-warning-500">
              <FiAlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <b className="block text-2xl font-bold text-gray-800 dark:text-white/90">
                {totals.warningCount}
              </b>
              <span className="text-xs text-gray-500 dark:text-gray-400">
                SV mức cảnh cáo
              </span>
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-error-50 text-error-600 dark:bg-error-500/15 dark:text-error-500">
              <FiSlash className="h-5 w-5" />
            </div>
            <div>
              <b className="block text-2xl font-bold text-gray-800 dark:text-white/90">
                {totals.bannedCount}
              </b>
              <span className="text-xs text-gray-500 dark:text-gray-400">
                SV bị cấm thi
              </span>
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      )}
      {dispatchMessage && (
        <div className="alert alert--success" role="status">
          {dispatchMessage}
        </div>
      )}
      {saveMessage && (
        <div className="alert alert--success" role="status">
          {saveMessage}
        </div>
      )}

      <form onSubmit={(event) => void handleSaveGrades(event)}>
        <ComponentCard
          title="Chuyên cần & Tổng kết học phần"
          desc="Bảng điểm theo trọng số 10% chuyên cần · 30% giữa kỳ · 60% cuối kỳ và ngưỡng cảnh báo 20% số tiết."
          action={
            <button
              type="submit"
              className="button button--primary"
              disabled={saving}
            >
              <FiSave className="h-4 w-4" />
              {saving ? 'Đang lưu…' : 'Lưu bảng điểm'}
            </button>
          }
        >
          <div className="admin-table-wrap">
            <table
              className="admin-table"
              aria-label="Bảng điểm chuyên cần và tổng kết"
            >
              <thead>
                <tr>
                  <th>Sinh viên</th>
                  <th>Số tiết vắng / Tổng</th>
                  <th>Cảnh báo 20%</th>
                  <th>Điểm CC (10%)</th>
                  <th>Giữa kỳ (30%)</th>
                  <th>Cuối kỳ (60%)</th>
                  <th>Tổng kết</th>
                </tr>
              </thead>
              <tbody>
                {summary.students.map((student) => {
                  const draft = drafts[student.code] ?? {
                    attendanceScore: String(student.attendanceScore),
                    midtermScore: '',
                    finalExamScore: '',
                  };
                  const preview = computePreview(draft);
                  const displayScore = preview.finalScore ?? student.finalScore;
                  const displayLetter = preview.letter ?? student.letterGrade;
                  return (
                    <tr key={student.code}>
                      <td className="whitespace-nowrap">
                        <b className="font-medium text-gray-800 dark:text-white/90">
                          {student.fullname}
                        </b>
                        <small>{student.code}</small>
                      </td>
                      <td>
                        <b className="font-medium text-gray-800 dark:text-white/90">
                          {student.absentPeriods}/{summary.totalPeriods} tiết
                        </b>
                        <small>
                          Vắng {student.absentRate}% ({student.absentCount} buổi)
                        </small>
                      </td>
                      <td>{warningBadge(student.warningStatus)}</td>
                      <td>
                        <input
                          className="grade-input"
                          type="number"
                          min={0}
                          max={10}
                          step="0.1"
                          value={draft.attendanceScore}
                          onChange={(event) =>
                            updateField(
                              student.code,
                              'attendanceScore',
                              event.target.value,
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          className="grade-input"
                          type="number"
                          min={0}
                          max={10}
                          step="0.1"
                          placeholder="—"
                          value={draft.midtermScore}
                          onChange={(event) =>
                            updateField(
                              student.code,
                              'midtermScore',
                              event.target.value,
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          className="grade-input"
                          type="number"
                          min={0}
                          max={10}
                          step="0.1"
                          placeholder="—"
                          value={draft.finalExamScore}
                          onChange={(event) =>
                            updateField(
                              student.code,
                              'finalExamScore',
                              event.target.value,
                            )
                          }
                        />
                      </td>
                      <td>
                        {displayScore !== null ? (
                          <Badge color={gradeBadgeColor(displayLetter)}>
                            {displayScore}
                            {displayLetter ? ` · ${displayLetter}` : ''}
                          </Badge>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </ComponentCard>
      </form>

      <ComponentCard
        title="Lịch sử cảnh cáo & thông báo cấm thi"
        desc="Các thông báo đã gửi qua kênh App & Email."
        action={<Badge color="primary">{notifications.length} thông báo</Badge>}
      >
        {notifications.length ? (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Sinh viên</th>
                  <th>Loại</th>
                  <th>Nội dung</th>
                  <th>Kênh Email</th>
                  <th>Thời gian</th>
                </tr>
              </thead>
              <tbody>
                {notifications.map((item) => {
                  const mail = emailStatusMeta(item.emailStatus);
                  return (
                    <tr key={item.id}>
                      <td>
                        <b className="font-medium text-gray-800 dark:text-white/90">
                          {item.studentCode}
                        </b>
                      </td>
                      <td>
                        <Badge
                          color={
                            item.type === 'EXAM_BANNED'
                              ? 'error'
                              : item.type === 'ATTENDANCE_OPENED'
                                ? 'info'
                                : 'warning'
                          }
                        >
                          {item.type === 'EXAM_BANNED'
                            ? 'Cấm thi'
                            : item.type === 'ATTENDANCE_OPENED'
                              ? 'Mở điểm danh'
                              : 'Cảnh cáo'}
                        </Badge>
                      </td>
                      <td>
                        <b className="font-medium text-gray-800 dark:text-white/90">
                          {item.title}
                        </b>
                        <small>{item.message}</small>
                      </td>
                      <td>
                        <Badge color={mail.color}>{mail.text}</Badge>
                        {item.emailTo && <small>{item.emailTo}</small>}
                      </td>
                      <td className="whitespace-nowrap text-xs text-gray-500 dark:text-gray-400">
                        {new Date(item.createdAt).toLocaleString('vi-VN')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <AsyncState
            kind="empty"
            message="Chưa có thông báo cảnh cáo nào được ghi nhận cho lớp này. Hệ thống sẽ tự động gửi khi sinh viên vượt ngưỡng số tiết (hoặc nhấn “Test gửi lại cảnh báo (Demo)” để kiểm thử)."
          />
        )}
      </ComponentCard>
    </div>
  );
}
