import { useEffect, useMemo, useState } from 'react';
import { FiSearch } from 'react-icons/fi';
import { useAuth } from '../../app/auth-provider';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import { CourseGrid } from '../../components/course-grid';
import { Badge } from '../../components/ui/badge';
import { PageBreadcrumb } from '../../components/ui/page-breadcrumb';
import type { Course } from '../../types';

export function CoursesPage() {
  const lecturer = useAuth().user?.role === 'lecturer';
  const [courses, setCourses] = useState<Course[]>([]);
  const [query, setQuery] = useState('');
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

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('vi');
    if (!q) return courses;
    return courses.filter((course) =>
      `${course.code} ${course.name} ${course.lecturerCode} ${course.roomName ?? ''}`
        .toLocaleLowerCase('vi')
        .includes(q),
    );
  }, [courses, query]);

  return (
    <div className="space-y-6">
      <PageBreadcrumb
        pageTitle={lecturer ? 'Lớp học phần tôi phụ trách' : 'Lớp học phần'}
      />

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-gray-200 bg-white px-5 py-4 dark:border-gray-800 dark:bg-white/[0.03]">
        <div className="flex items-center gap-3">
          {!lecturer && (
            <span className="text-sm text-gray-500 dark:text-gray-400">
              Mở lớp để xem danh sách sinh viên, lịch học, báo cáo chuyên cần và
              tạo phiên điểm danh.
            </span>
          )}
          <Badge color="primary">{filtered.length} lớp</Badge>
        </div>
        <div className="relative w-full sm:w-72">
          <FiSearch className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={
              lecturer
                ? 'Tìm mã lớp, tên học phần…'
                : 'Tìm mã lớp, tên học phần, GV…'
            }
            className="h-10 w-full rounded-lg border border-gray-300 bg-transparent py-2 pr-3.5 pl-10 text-sm text-gray-800 placeholder:text-gray-400 focus:border-brand-300 focus:outline-none focus:ring-3 focus:ring-brand-500/15 dark:border-gray-700 dark:bg-gray-900 dark:text-white/90"
          />
        </div>
      </div>

      {loading ? (
        <AsyncState kind="loading" message="Đang tải danh sách lớp…" />
      ) : error ? (
        <AsyncState kind="error" message={error} onRetry={load} />
      ) : filtered.length ? (
        <CourseGrid courses={filtered} />
      ) : (
        <AsyncState
          kind="empty"
          message={
            courses.length
              ? 'Không tìm thấy lớp học phần khớp từ khóa.'
              : 'Chưa có lớp học nào được phân công.'
          }
        />
      )}
    </div>
  );
}
