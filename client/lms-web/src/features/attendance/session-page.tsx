import { useEffect, useState } from 'react';
import { FiArrowLeft, FiFileText, FiSlash } from 'react-icons/fi';
import { Link, useParams } from 'react-router-dom';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import { Badge } from '../../components/ui/badge';
import { ComponentCard } from '../../components/ui/component-card';
import { PageBreadcrumb } from '../../components/ui/page-breadcrumb';
import type { AttendanceSession } from '../../types';

export function SessionPage() {
  const externalId = decodeURIComponent(useParams().externalId ?? '');
  const [session, setSession] = useState<AttendanceSession | null>(null);
  const [records, setRecords] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<'records' | 'cancel' | ''>('');

  function load() {
    setLoading(true);
    setError('');
    lmsApi
      .session(externalId)
      .then(setSession)
      .catch((reason) =>
        setError(
          reason instanceof Error ? reason.message : 'Không thể tải phiên',
        ),
      )
      .finally(() => setLoading(false));
  }

  useEffect(load, [externalId]);

  async function inspectRecords() {
    setAction('records');
    setError('');
    try {
      setRecords(JSON.stringify(await lmsApi.records(externalId), null, 2));
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Không thể tải records',
      );
    } finally {
      setAction('');
    }
  }

  async function cancel() {
    setAction('cancel');
    setError('');
    try {
      setSession(await lmsApi.cancelSession(externalId));
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Không thể hủy phiên',
      );
    } finally {
      setAction('');
    }
  }

  if (loading)
    return <AsyncState kind="loading" message="Đang đọc trạng thái phiên…" />;
  if (!session)
    return (
      <AsyncState
        kind="error"
        message={error || 'Không tìm thấy phiên'}
        onRetry={load}
      />
    );

  return (
    <div className="space-y-6">
      <PageBreadcrumb
        pageTitle="Chi tiết phiên điểm danh"
        crumbs={[
          { label: 'Tổng quan', to: '/' },
          { label: 'Lớp học phần', to: '/courses' },
          { label: 'Chi tiết phiên' },
        ]}
      />

      <Link className="back-link" to="/courses">
        <FiArrowLeft className="h-4 w-4" /> Danh sách lớp học phần
      </Link>

      {error && (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      )}

      <ComponentCard
        title="Trạng thái phiên Attendance"
        desc="Theo dõi trạng thái và kết quả trả về từ hệ thống điểm danh."
        action={
          <Badge color={session.status === 'cancelled' ? 'error' : 'success'}>
            {session.status}
          </Badge>
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="text-xs font-medium uppercase tracking-wider text-gray-400">
              Mã phiên LMS
            </span>
            <p className="mt-1 font-mono text-lg font-semibold text-gray-800 dark:text-white/90">
              {session.externalId}
            </p>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              {session.participantCount} sinh viên ·{' '}
              {session.finalized ? 'Đã chốt điểm danh' : 'Đang mở điểm danh'}
            </p>
          </div>

          <div className="action-cluster">
            <button
              type="button"
              className="button button--secondary"
              disabled={Boolean(action)}
              onClick={() => void inspectRecords()}
            >
              <FiFileText className="h-4 w-4" />
              {action === 'records' ? 'Đang tải…' : 'Xem records'}
            </button>
            <button
              type="button"
              className="button button--danger"
              disabled={Boolean(action) || session.status === 'cancelled'}
              onClick={() => void cancel()}
            >
              <FiSlash className="h-4 w-4" />
              {action === 'cancel' ? 'Đang hủy…' : 'Hủy phiên'}
            </button>
          </div>
        </div>
      </ComponentCard>

      {records && (
        <ComponentCard
          title="Records từ Attendance"
          desc="Dữ liệu kỹ thuật trả về nguyên trạng từ API Attendance."
        >
          <pre className="max-h-[480px] overflow-auto rounded-xl bg-gray-900 p-4 text-xs leading-relaxed text-gray-100">
            {records}
          </pre>
        </ComponentCard>
      )}
    </div>
  );
}
