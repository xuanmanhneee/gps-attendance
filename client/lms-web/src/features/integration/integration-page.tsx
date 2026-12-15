import { useEffect, useMemo, useState } from 'react';
import {
  FiCheckCircle,
  FiRefreshCw,
  FiServer,
  FiXCircle,
} from 'react-icons/fi';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import type { CallReport } from '../../types';

type FilterKind = 'all' | 'ok' | 'error' | 'attendance' | 'mock';

export function IntegrationPage() {
  const [report, setReport] = useState<CallReport[]>([]);
  const [filter, setFilter] = useState<FilterKind>('all');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  function load() {
    setLoading(true);
    setError('');
    lmsApi
      .integrationReport()
      .then(setReport)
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
      setNotice('Đã đồng bộ Unit, User, khóa học và tài khoản.');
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

  const orderedReport = useMemo(() => report.slice().reverse(), [report]);
  const successCount = report.filter((call) => call.ok).length;
  const failureCount = report.length - successCount;
  const realCount = report.filter((call) => call.source === 'attendance').length;
  const mockCount = report.filter((call) => call.source === 'mock').length;

  const filteredReport = useMemo(() => {
    switch (filter) {
      case 'ok':
        return orderedReport.filter((call) => call.ok);
      case 'error':
        return orderedReport.filter((call) => !call.ok);
      case 'attendance':
        return orderedReport.filter((call) => call.source === 'attendance');
      case 'mock':
        return orderedReport.filter((call) => call.source === 'mock');
      default:
        return orderedReport;
    }
  }, [orderedReport, filter]);

  if (loading)
    return <AsyncState kind="loading" message="Đang tải lịch sử tích hợp…" />;

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">Attendance integration</p>
          <h1>Trạng thái đồng bộ</h1>
          <span>
            Báo cáo từng operation mà LMS gửi sang hệ thống Attendance.
          </span>
        </div>
        <button
          type="button"
          className="button button--primary"
          disabled={syncing}
          onClick={() => void sync()}
        >
          <FiRefreshCw className={syncing ? 'spin' : ''} aria-hidden="true" />{' '}
          {syncing ? 'Đang đồng bộ…' : 'Đồng bộ ngay'}
        </button>
      </header>

      {notice && (
        <div className="alert alert--success" role="status">
          <FiCheckCircle aria-hidden="true" /> {notice}
        </div>
      )}
      {error && (
        <div className="alert alert--error" role="alert">
          <FiXCircle aria-hidden="true" /> {error}
        </div>
      )}

      <section className="stats-grid integration-stats">
        <div className="stat-card stat-card--lead">
          <FiServer aria-hidden="true" />
          <div>
            <b>{realCount}</b>
            <span>Lời gọi Attendance thật</span>
          </div>
        </div>
        <div className="stat-card stat-card--success">
          <FiCheckCircle aria-hidden="true" />
          <div>
            <b>{successCount}</b>
            <span>Operation thành công</span>
          </div>
        </div>
        <div className="stat-card stat-card--danger">
          <FiXCircle aria-hidden="true" />
          <div>
            <b>{failureCount}</b>
            <span>Lỗi được ghi nhận</span>
          </div>
        </div>
      </section>

      <section className="table-panel">
        <div className="table-panel__header">
          <div>
            <p className="eyebrow">Operation log</p>
            <h2 style={{ marginBottom: 0 }}>Lịch sử gọi API</h2>
          </div>
          <span className="count-badge">{report.length} bản ghi</span>
        </div>

        {report.length > 0 && (
          <div className="toolbar">
            <div className="filter-pills" role="group" aria-label="Lọc lịch sử API">
              <button
                type="button"
                className={`filter-pill ${filter === 'all' ? 'active' : ''}`}
                onClick={() => setFilter('all')}
              >
                Tất cả <span>{report.length}</span>
              </button>
              <button
                type="button"
                className={`filter-pill ${filter === 'ok' ? 'active' : ''}`}
                onClick={() => setFilter('ok')}
              >
                Thành công <span>{successCount}</span>
              </button>
              <button
                type="button"
                className={`filter-pill ${filter === 'error' ? 'active' : ''}`}
                onClick={() => setFilter('error')}
              >
                Lỗi <span>{failureCount}</span>
              </button>
              <button
                type="button"
                className={`filter-pill ${filter === 'attendance' ? 'active' : ''}`}
                onClick={() => setFilter('attendance')}
              >
                Attendance <span>{realCount}</span>
              </button>
              {mockCount > 0 && (
                <button
                  type="button"
                  className={`filter-pill ${filter === 'mock' ? 'active' : ''}`}
                  onClick={() => setFilter('mock')}
                >
                  Mock <span>{mockCount}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {report.length === 0 ? (
          <AsyncState
            kind="empty"
            message="Chưa có operation tích hợp nào được ghi nhận."
          />
        ) : filteredReport.length === 0 ? (
          <AsyncState
            kind="empty"
            message="Không có bản ghi nào khớp bộ lọc đang chọn."
          />
        ) : (
          <div className="data-table data-table--integration" role="table">
            <div className="data-table__head" role="row">
              <span>Endpoint</span>
              <span>Nguồn</span>
              <span>Trạng thái</span>
              <span>Thời gian</span>
            </div>
            {filteredReport.map((call, index) => (
              <div
                className="data-table__row"
                role="row"
                key={`${call.endpoint}-${call.at}-${index}`}
              >
                <b className="mono">{call.endpoint}</b>
                <span>
                  <i
                    className={`status ${call.source === 'mock' ? 'status--warning' : 'status--info'}`}
                  >
                    {call.source}
                  </i>
                </span>
                <span className={call.ok ? 'text-success' : 'text-danger'}>
                  {call.ok ? 'Thành công' : call.message || 'Thất bại'}
                </span>
                <time className="tabular">
                  {new Date(call.at).toLocaleString('vi-VN')}
                </time>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
