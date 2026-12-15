import { useEffect, useMemo, useState } from 'react';
import {
  FiArrowLeft,
  FiBarChart2,
  FiCalendar,
  FiSearch,
  FiX,
} from 'react-icons/fi';
import { Link, useParams } from 'react-router-dom';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import type { CourseDetail } from '../../types';

export function CourseDetailPage() {
  const classId = Number(useParams().classId);
  const [detail, setDetail] = useState<CourseDetail | null>(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  function load() {
    setLoading(true);
    setError('');
    lmsApi
      .course(classId)
      .then(setDetail)
      .catch((reason) =>
        setError(
          reason instanceof Error ? reason.message : 'Không thể tải lớp học',
        ),
      )
      .finally(() => setLoading(false));
  }

  useEffect(load, [classId]);

  const filteredStudents = useMemo(() => {
    if (!detail) return [];
    const query = search.trim().toLocaleLowerCase('vi');
    if (!query) return detail.students;
    return detail.students.filter((student) =>
      `${student.code} ${student.fullname} ${student.unitCode}`
        .toLocaleLowerCase('vi')
        .includes(query),
    );
  }, [detail, search]);

  if (loading) return <AsyncState kind="loading" message="Đang tải lớp học…" />;
  if (error || !detail)
    return (
      <AsyncState
        kind="error"
        message={error || 'Không tìm thấy lớp học'}
        onRetry={load}
      />
    );

  return (
    <>
      <Link className="back-link" to="/courses">
        <FiArrowLeft aria-hidden="true" /> Danh sách lớp
      </Link>

      <section className="detail-hero">
        <div>
          <p className="eyebrow">{detail.course.code} · Học kỳ 1</p>
          <h1>{detail.course.name}</h1>
          <span>
            {detail.students.length} sinh viên · Giảng viên{' '}
            {detail.course.lecturerCode}
          </span>
        </div>
        <div className="action-cluster">
          <Link
            className="button button--ghost-light"
            to={`/courses/${classId}/report`}
          >
            <FiBarChart2 aria-hidden="true" /> Báo cáo
          </Link>
          <Link
            className="button button--light"
            to={`/courses/${classId}/create-session`}
          >
            <FiCalendar aria-hidden="true" /> Tạo phiên điểm danh
          </Link>
        </div>
      </section>

      <section className="table-panel">
        <div className="table-panel__header">
          <div>
            <p className="eyebrow">Roster lớp học</p>
            <h2 style={{ marginBottom: 0 }}>Danh sách sinh viên</h2>
          </div>
          <div className="action-cluster">
            {detail.students.length > 0 && (
              <label className="search-box" style={{ minWidth: 220 }}>
                <FiSearch aria-hidden="true" />
                <input
                  aria-label="Tìm sinh viên trong lớp"
                  placeholder="Tìm mã SV, họ tên, đơn vị…"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                {search && (
                  <button
                    type="button"
                    className="search-box__clear"
                    aria-label="Xóa từ khóa tìm kiếm"
                    onClick={() => setSearch('')}
                  >
                    <FiX size={13} />
                  </button>
                )}
              </label>
            )}
            <span className="count-badge">
              {search
                ? `${filteredStudents.length} / ${detail.students.length}`
                : `${detail.students.length} thành viên`}
            </span>
          </div>
        </div>

        {detail.students.length === 0 ? (
          <AsyncState
            kind="empty"
            message="Lớp chưa có sinh viên trong roster."
          />
        ) : filteredStudents.length === 0 ? (
          <AsyncState
            kind="empty"
            message={`Không có sinh viên khớp với "${search}".`}
          />
        ) : (
          <div
            className="data-table"
            role="table"
            aria-label="Danh sách sinh viên"
          >
            <div className="data-table__head" role="row">
              <span>Mã sinh viên</span>
              <span>Họ và tên</span>
              <span>Đơn vị</span>
              <span>Trạng thái</span>
            </div>
            {filteredStudents.map((student) => {
              const initial =
                student.fullname.trim().split(' ').at(-1)?.[0] ?? 'S';
              return (
                <div
                  className="data-table__row"
                  role="row"
                  key={student.code}
                >
                  <b className="mono">{student.code}</b>
                  <span className="data-table__student">
                    <span className="avatar avatar--sm" aria-hidden="true">
                      {initial}
                    </span>
                    <b>{student.fullname}</b>
                  </span>
                  <span>
                    <span className="unit-pill">{student.unitCode}</span>
                  </span>
                  <span>
                    <i className="status status--success">Đã ghi danh</i>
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
