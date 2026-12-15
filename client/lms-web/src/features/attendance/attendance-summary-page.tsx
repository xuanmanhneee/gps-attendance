import { useEffect, useMemo, useState } from 'react';
import { FiArrowLeft, FiSearch, FiX } from 'react-icons/fi';
import { Link, useParams } from 'react-router-dom';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import type { AttendanceSummary } from '../../types';

function rateTier(rate: number) {
  if (rate >= 80) return 'high';
  if (rate >= 60) return 'mid';
  return 'low';
}

export function AttendanceSummaryPage() {
  const classId = Number(useParams().classId);
  const [summary, setSummary] = useState<AttendanceSummary | null>(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  function load() {
    setLoading(true);
    setError('');
    lmsApi
      .attendanceSummary(classId)
      .then(setSummary)
      .catch((reason) =>
        setError(
          reason instanceof Error ? reason.message : 'Không thể tải báo cáo',
        ),
      )
      .finally(() => setLoading(false));
  }

  useEffect(load, [classId]);

  const totals = useMemo(
    () =>
      summary?.students.reduce(
        (result, student) => ({
          present: result.present + student.presentCount,
          late: result.late + student.lateCount,
          absent: result.absent + student.absentCount,
          excused: result.excused + student.excusedCount,
        }),
        { present: 0, late: 0, absent: 0, excused: 0 },
      ),
    [summary],
  );

  const filteredStudents = useMemo(() => {
    if (!summary) return [];
    const query = search.trim().toLocaleLowerCase('vi');
    if (!query) return summary.students;
    return summary.students.filter((student) =>
      `${student.code} ${student.fullname}`
        .toLocaleLowerCase('vi')
        .includes(query),
    );
  }, [summary, search]);

  if (loading)
    return (
      <AsyncState kind="loading" message="Đang tổng hợp dữ liệu điểm danh…" />
    );
  if (error || !summary || !totals)
    return (
      <AsyncState
        kind="error"
        message={error || 'Không có dữ liệu báo cáo'}
        onRetry={load}
      />
    );

  return (
    <>
      <Link className="back-link" to={`/courses/${classId}`}>
        <FiArrowLeft aria-hidden="true" /> Chi tiết lớp
      </Link>
      <header className="page-header">
        <div>
          <p className="eyebrow">{summary.class.code}</p>
          <h1>Báo cáo điểm danh</h1>
          <span>
            {summary.class.name} · {summary.finalizedSessionCount} phiên đã chốt
          </span>
        </div>
        <span className="status status--warning">Dữ liệu mẫu</span>
      </header>

      <section className="summary-strip" aria-label="Tổng hợp lượt điểm danh">
        <div className="summary-strip__item">
          <span className="summary-strip__dot summary-strip__dot--present" />
          <div>
            <b>{totals.present}</b>
            <span>Có mặt</span>
          </div>
        </div>
        <div className="summary-strip__item">
          <span className="summary-strip__dot summary-strip__dot--late" />
          <div>
            <b>{totals.late}</b>
            <span>Đi trễ</span>
          </div>
        </div>
        <div className="summary-strip__item">
          <span className="summary-strip__dot summary-strip__dot--absent" />
          <div>
            <b>{totals.absent}</b>
            <span>Vắng</span>
          </div>
        </div>
        <div className="summary-strip__item">
          <span className="summary-strip__dot summary-strip__dot--excused" />
          <div>
            <b>{totals.excused}</b>
            <span>Có phép</span>
          </div>
        </div>
      </section>

      <section className="table-panel">
        <div className="table-panel__header">
          <div>
            <p className="eyebrow">Chi tiết chuyên cần</p>
            <h2 style={{ marginBottom: 0 }}>Bảng điểm danh sinh viên</h2>
          </div>
          <label className="search-box" style={{ minWidth: 220 }}>
            <FiSearch aria-hidden="true" />
            <input
              aria-label="Tìm sinh viên trong báo cáo"
              placeholder="Tìm mã SV hoặc họ tên…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            {search && (
              <button
                type="button"
                className="search-box__clear"
                aria-label="Xóa tìm kiếm"
                onClick={() => setSearch('')}
              >
                <FiX size={13} />
              </button>
            )}
          </label>
        </div>

        {filteredStudents.length === 0 ? (
          <AsyncState
            kind="empty"
            message={`Không có sinh viên khớp với "${search}".`}
          />
        ) : (
          <div
            className="data-table data-table--report"
            role="table"
            aria-label="Báo cáo điểm danh sinh viên"
          >
            <div className="data-table__head" role="row">
              <span>Sinh viên</span>
              <span>Có mặt</span>
              <span>Trễ</span>
              <span>Vắng</span>
              <span>Có phép</span>
              <span>Tỷ lệ</span>
            </div>
            {filteredStudents.map((student) => {
              const tier = rateTier(student.attendanceRate);
              return (
                <div
                  className="data-table__row"
                  role="row"
                  key={student.code}
                >
                  <span>
                    <b>{student.fullname}</b>
                    <small className="mono">{student.code}</small>
                  </span>
                  <span className="tabular">{student.presentCount}</span>
                  <span className="tabular">{student.lateCount}</span>
                  <span className="tabular">{student.absentCount}</span>
                  <span className="tabular">{student.excusedCount}</span>
                  <span className={`rate-cell rate-cell--${tier}`}>
                    <b>{student.attendanceRate}%</b>
                    <i className="progress">
                      <i style={{ width: `${student.attendanceRate}%` }} />
                    </i>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
