import { useEffect, useMemo, useState } from 'react';
import { FiSearch, FiX } from 'react-icons/fi';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import { CourseGrid } from '../../components/course-grid';
import type { Course } from '../../types';

export function CoursesPage() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  function load() {
    setLoading(true);
    setError('');
    lmsApi
      .courses()
      .then(setCourses)
      .catch((reason) =>
        setError(
          reason instanceof Error ? reason.message : 'Không thể tải lớp học',
        ),
      )
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  const filteredCourses = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('vi');
    if (!query) return courses;
    return courses.filter((course) =>
      `${course.code} ${course.name} ${course.lecturerCode}`
        .toLocaleLowerCase('vi')
        .includes(query),
    );
  }, [courses, search]);

  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">Học vụ</p>
          <h1>Lớp học</h1>
          <span>
            Mở lớp để xem danh sách sinh viên, báo cáo chuyên cần và tạo phiên
            điểm danh.
          </span>
        </div>
        <span className="count-badge">{courses.length} lớp</span>
      </header>

      {!loading && !error && courses.length > 0 && (
        <div className="toolbar">
          <label className="search-box">
            <FiSearch aria-hidden="true" />
            <input
              aria-label="Tìm kiếm lớp học"
              placeholder="Tìm theo mã lớp, tên môn hoặc mã giảng viên…"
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
          {search && (
            <span className="count-badge">
              {filteredCourses.length} / {courses.length} lớp phù hợp
            </span>
          )}
        </div>
      )}

      {loading ? (
        <AsyncState kind="loading" message="Đang tải danh sách lớp…" />
      ) : error ? (
        <AsyncState kind="error" message={error} onRetry={load} />
      ) : filteredCourses.length ? (
        <CourseGrid courses={filteredCourses} />
      ) : courses.length ? (
        <AsyncState
          kind="empty"
          message={`Không tìm thấy lớp học phù hợp với "${search}".`}
        />
      ) : (
        <AsyncState
          kind="empty"
          message="Chưa có lớp học nào được phân công."
        />
      )}
    </>
  );
}
