import { useEffect, useState } from 'react';
import {
  FiArrowLeft,
  FiCheck,
  FiCopy,
  FiFileText,
  FiLock,
  FiSlash,
  FiUnlock,
  FiUsers,
} from 'react-icons/fi';
import { Link, useParams } from 'react-router-dom';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import type { AttendanceSession } from '../../types';

function formatStatusLabel(status: string) {
  if (status === 'cancelled') return 'Đã hủy';
  if (status === 'open' || status === 'active') return 'Đang hoạt động';
  if (status === 'closed') return 'Đã đóng';
  return status;
}

export function SessionPage() {
  const externalId = decodeURIComponent(useParams().externalId ?? '');
  const [session, setSession] = useState<AttendanceSession | null>(null);
  const [records, setRecords] = useState('');
  const [copied, setCopied] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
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
      setConfirmCancel(false);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Không thể hủy phiên',
      );
    } finally {
      setAction('');
    }
  }

  async function copyRecords() {
    if (!records) return;
    try {
      await navigator.clipboard.writeText(records);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard permission errors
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

  const isCancelled = session.status === 'cancelled';

  return (
    <>
      <Link className="back-link" to="/courses">
        <FiArrowLeft aria-hidden="true" /> Danh sách lớp
      </Link>
      <header className="page-header">
        <div>
          <p className="eyebrow">Điểm danh</p>
          <h1>Chi tiết phiên</h1>
          <span>Theo dõi trạng thái và kết quả trả về từ Attendance.</span>
        </div>
        <span
          className={`status status--${isCancelled ? 'danger' : 'success'}`}
        >
          {formatStatusLabel(session.status)}
        </span>
      </header>

      {error && (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      )}

      <section className="session-card">
        <div className="session-card__identity">
          <span>Mã phiên LMS</span>
          <b className="mono">{session.externalId}</b>
          <div className="session-meta-pills">
            <span className="session-meta-pill tabular">
              <FiUsers aria-hidden="true" /> {session.participantCount} sinh
              viên
            </span>
            <span className="session-meta-pill">
              {session.finalized ? (
                <>
                  <FiLock aria-hidden="true" /> Đã chốt sổ
                </>
              ) : (
                <>
                  <FiUnlock aria-hidden="true" /> Đang mở
                </>
              )}
            </span>
          </div>
        </div>
        <div className="action-cluster">
          <button
            type="button"
            className="button button--secondary"
            disabled={Boolean(action)}
            onClick={() => void inspectRecords()}
          >
            <FiFileText aria-hidden="true" />{' '}
            {action === 'records' ? 'Đang tải…' : 'Xem records'}
          </button>
          <button
            type="button"
            className="button button--danger"
            disabled={Boolean(action) || isCancelled}
            onClick={() => setConfirmCancel(true)}
          >
            <FiSlash aria-hidden="true" /> Hủy phiên
          </button>
        </div>
      </section>

      {confirmCancel && !isCancelled && (
        <div className="confirm-bar" role="alertdialog" aria-label="Xác nhận hủy phiên">
          <p>
            Bạn chắc chắn muốn hủy phiên điểm danh này? Thao tác không thể hoàn
            tác.
          </p>
          <div className="action-cluster">
            <button
              type="button"
              className="button button--secondary button--small"
              disabled={action === 'cancel'}
              onClick={() => setConfirmCancel(false)}
            >
              Giữ lại
            </button>
            <button
              type="button"
              className="button button--danger-solid button--small"
              disabled={action === 'cancel'}
              onClick={() => void cancel()}
            >
              {action === 'cancel' ? 'Đang hủy…' : 'Xác nhận hủy'}
            </button>
          </div>
        </div>
      )}

      {records && (
        <section className="records-panel">
          <header>
            <div>
              <h2>Records từ Attendance</h2>
              <span>Dữ liệu kỹ thuật trả về nguyên trạng</span>
            </div>
            <button
              type="button"
              className="button button--secondary button--small"
              onClick={() => void copyRecords()}
            >
              {copied ? (
                <>
                  <FiCheck aria-hidden="true" /> Đã sao chép
                </>
              ) : (
                <>
                  <FiCopy aria-hidden="true" /> Sao chép JSON
                </>
              )}
            </button>
          </header>
          <pre>{records}</pre>
        </section>
      )}
    </>
  );
}
