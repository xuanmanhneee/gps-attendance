import { request } from '../../api/http-client';
import { useEffect, useState } from 'react';
import {
  FiCheckCircle,
  FiRefreshCw,
  FiServer,
  FiXCircle,
} from 'react-icons/fi';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import { Badge } from '../../components/ui/badge';
import { ComponentCard } from '../../components/ui/component-card';
import { PageBreadcrumb } from '../../components/ui/page-breadcrumb';
import type { CallReport } from '../../types';

type Queue = {
  jobs: {
    id: number;
    kind: string;
    key: string;
    state: string;
    attempts: number;
    error: string | null;
    retryAt: number;
  }[];
  review: { kind: string; ref: string }[];
};
export function IntegrationPage() {
  const [queue, setQueue] = useState<Queue>({ jobs: [], review: [] });
  const [filter, setFilter] = useState('');
  const [report, setReport] = useState<CallReport[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  function load() {
    setLoading(true);
    setError('');
    Promise.all([
      lmsApi.integrationReport(),
      request<Queue>('/api/admin/sync-jobs'),
    ])
      .then(([calls, jobs]) => {
        setReport(calls);
        setQueue(jobs);
      })
      .catch((reason) =>
        setError(
          reason instanceof Error
            ? reason.message
            : 'Không thể tải báo cáo tích hợp',
        ),
      )
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  async function sync() {
    setSyncing(true);
    setError('');
    setNotice('');
    try {
      const result = await lmsApi.sync();
      setReport(result.report);
      load();
      setNotice('Đã đồng bộ Unit, User, lớp học phần.');
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Không thể đồng bộ Attendance',
      );
    } finally {
      setSyncing(false);
    }
  }

  if (loading)
    return <AsyncState kind="loading" message="Đang tải lịch sử tích hợp…" />;

  const successCount = report.filter((call) => call.ok).length;
  const failureCount = report.length - successCount;
  const realCount = report.filter(
    (call) => call.source === 'attendance',
  ).length;

  return (
    <div className="space-y-6">
      <PageBreadcrumb pageTitle="Trạng thái đồng bộ Attendance" />
      <ComponentCard title="Hàng đợi đồng bộ">
        <div className="flex gap-3">
          <select
            aria-label="Trạng thái"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">Tất cả</option>
            <option value="PENDING">Chờ</option>
            <option value="FAILED">Lỗi</option>
          </select>
          <button className="button button--secondary" onClick={load}>
            Làm mới
          </button>
        </div>
        {queue.jobs
          .filter((j) => !filter || j.state === filter)
          .map((j) => (
            <div key={j.id} className="border-b py-2">
              {j.kind} · {j.key} · {j.state} · {j.attempts} lần {j.error}{' '}
              {j.state === 'PENDING' &&
                j.retryAt > 0 &&
                new Date(j.retryAt).toLocaleString('vi-VN')}{' '}
              {j.state !== 'SYNCED' && (
                <button
                  className="button button--secondary"
                  disabled={syncing}
                  onClick={async () => {
                    setSyncing(true);
                    try {
                      await request('/api/admin/sync-jobs/' + j.id + '/retry', {
                        method: 'POST',
                      });
                      load();
                    } catch (e) {
                      setError(String(e));
                    } finally {
                      setSyncing(false);
                    }
                  }}
                >
                  Thử lại
                </button>
              )}
            </div>
          ))}
        {!!queue.review.length && (
          <details>
            <summary>Cần xác minh ({queue.review.length})</summary>
            {queue.review.map((r) => (
              <p key={r.kind + r.ref}>
                {r.kind} · {r.ref}
              </p>
            ))}
          </details>
        )}
      </ComponentCard>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-gray-200 bg-white px-5 py-4 dark:border-gray-800 dark:bg-white/[0.03]">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Báo cáo từng operation mà LMS gửi sang hệ thống Attendance qua REST
          API.
        </p>
        <button
          type="button"
          className="button button--primary"
          disabled={syncing}
          onClick={() => void sync()}
        >
          <FiRefreshCw className={`h-4 w-4 ${syncing ? 'spin' : ''}`} />
          {syncing ? 'Đang đồng bộ…' : 'Đồng bộ ngay'}
        </button>
      </div>

      {notice && (
        <div className="alert alert--success" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      )}

      <section className="stats-grid">
        <div className="stat-card stat-card--lead">
          <FiServer />
          <div>
            <b>{realCount}</b>
            <span>Lời gọi Attendance thật</span>
          </div>
        </div>
        <div className="stat-card">
          <FiCheckCircle />
          <div>
            <b>{successCount}</b>
            <span>Operation thành công</span>
          </div>
        </div>
        <div className="stat-card stat-card--danger">
          <FiXCircle />
          <div>
            <b>{failureCount}</b>
            <span>Lỗi được ghi nhận</span>
          </div>
        </div>
      </section>

      <ComponentCard
        title="Lịch sử gọi API"
        desc="Nhật ký các lần đồng bộ Unit, User, Tag và phiên điểm danh."
        action={<Badge color="primary">{report.length} bản ghi</Badge>}
      >
        {report.length ? (
          <div className="data-table data-table--integration" role="table">
            <div className="data-table__head" role="row">
              <span>Endpoint</span>
              <span>Nguồn</span>
              <span>Trạng thái</span>
              <span>Thời gian</span>
            </div>
            {report
              .slice()
              .reverse()
              .map((call, index) => (
                <div
                  className="data-table__row"
                  role="row"
                  key={`${call.endpoint}-${call.at}-${index}`}
                >
                  <b className="font-mono text-xs">{call.endpoint}</b>
                  <span>
                    <Badge color="info">{call.source}</Badge>
                  </span>
                  <span className={call.ok ? 'text-success' : 'text-danger'}>
                    {call.ok ? 'Thành công' : call.message || 'Thất bại'}
                  </span>
                  <time className="text-xs text-gray-500 dark:text-gray-400">
                    {new Date(call.at).toLocaleString('vi-VN')}
                  </time>
                </div>
              ))}
          </div>
        ) : (
          <AsyncState
            kind="empty"
            message="Chưa có operation tích hợp nào được ghi nhận."
          />
        )}
      </ComponentCard>
    </div>
  );
}
