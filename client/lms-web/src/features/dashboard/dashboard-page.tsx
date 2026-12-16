import { useEffect, useState } from 'react';
import {
  FiArrowRight,
  FiBookOpen,
  FiCalendar,
  FiMapPin,
  FiRefreshCw,
  FiUsers,
} from 'react-icons/fi';
import { Link } from 'react-router-dom';
import { lmsApi } from '../../api/lms-api';
import { useAuth } from '../../app/auth-provider';
import { AsyncState } from '../../components/async-state';
import { Badge } from '../../components/ui/badge';
import { ComponentCard } from '../../components/ui/component-card';
import { PageBreadcrumb } from '../../components/ui/page-breadcrumb';
import type { AttendanceOptions, Building, Course } from '../../types';
import { GeneralSessionForm } from '../attendance/general-session-form';

export function DashboardPage() {
  const { user } = useAuth();
  const [courses, setCourses] = useState<Course[]>([]);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [attendanceOptions, setAttendanceOptions] =
    useState<AttendanceOptions | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  function load() {
    setLoading(true);
    setError('');
    Promise.all([
      lmsApi.courses(),
      lmsApi.buildings(),
      user?.role === 'lecturer'
        ? lmsApi.attendanceOptions()
        : Promise.resolve(null),
    ])
      .then(([nextCourses, nextBuildings, nextOptions]) => {
        setCourses(nextCourses);
        setBuildings(nextBuildings);
        setAttendanceOptions(nextOptions);
      })
      .catch((reason) =>
        setError(
          reason instanceof Error
            ? reason.message
            : 'Không thể tải tổng quan',
        ),
      )
      .finally(() => setLoading(false));
  }

  useEffect(load, []);
  if (loading)
    return <AsyncState kind="loading" message="Đang tải tổng quan học kỳ…" />;
  if (error)
    return <AsyncState kind="error" message={error} onRetry={load} />;

  const lecturerCount = new Set(courses.map((course) => course.lecturerCode)).size;
  const totalStudents = courses.reduce(
    (sum, course) => sum + (course.studentCount ?? 0),
    0,
  );

  return (
    <div className="space-y-6">
      <PageBreadcrumb
        pageTitle="Tổng quan học kỳ"
        crumbs={[{ label: 'DLU LMS' }, { label: 'Tổng quan' }]}
      />

      {/* TailAdmin Metric Cards */}
      <section
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        aria-label="Tổng quan"
      >
        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400">
            <FiBookOpen className="h-6 w-6" />
          </div>
          <div className="mt-4 flex items-end justify-between">
            <div>
              <span className="text-sm text-gray-500 dark:text-gray-400">
                Lớp học phần
              </span>
              <h3 className="mt-1 text-2xl font-bold text-gray-800 dark:text-white/90">
                {courses.length}
              </h3>
            </div>
            <Badge color="primary">Đang mở</Badge>
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-success-50 text-success-600 dark:bg-success-500/15 dark:text-success-500">
            <FiUsers className="h-6 w-6" />
          </div>
          <div className="mt-4 flex items-end justify-between">
            <div>
              <span className="text-sm text-gray-500 dark:text-gray-400">
                Giảng viên phụ trách
              </span>
              <h3 className="mt-1 text-2xl font-bold text-gray-800 dark:text-white/90">
                {lecturerCount}
              </h3>
            </div>
            <Badge color="success">Hoạt động</Badge>
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-light-50 text-blue-light-600 dark:bg-blue-light-500/15 dark:text-blue-light-500">
            <FiMapPin className="h-6 w-6" />
          </div>
          <div className="mt-4 flex items-end justify-between">
            <div>
              <span className="text-sm text-gray-500 dark:text-gray-400">
                Tòa nhà GPS
              </span>
              <h3 className="mt-1 text-2xl font-bold text-gray-800 dark:text-white/90">
                {buildings.length}
              </h3>
            </div>
            <Badge color="info">Tọa độ sẵn sàng</Badge>
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-warning-50 text-warning-600 dark:bg-warning-500/15 dark:text-warning-500">
            <FiCalendar className="h-6 w-6" />
          </div>
          <div className="mt-4 flex items-end justify-between">
            <div>
              <span className="text-sm text-gray-500 dark:text-gray-400">
                Lượt ghi danh lớp
              </span>
              <h3 className="mt-1 text-2xl font-bold text-gray-800 dark:text-white/90">
                {totalStudents}
              </h3>
            </div>
            <Link
              to="/timetable"
              className="text-xs font-medium text-brand-500 hover:text-brand-600 dark:text-brand-400"
            >
              Xem TKB →
            </Link>
          </div>
        </div>
      </section>

      {/* Main Action Section */}
      {user?.role === 'lecturer' && attendanceOptions ? (
        <ComponentCard
          title="Tạo phiên điểm danh chung"
          desc="Khởi tạo nhanh phiên điểm danh độc lập theo Unit hoặc chọn sinh viên cụ thể."
          action={
            <Link className="button button--secondary" to="/courses">
              Danh sách lớp <FiArrowRight className="h-4 w-4" />
            </Link>
          }
        >
          <GeneralSessionForm
            buildings={buildings}
            options={attendanceOptions}
          />
        </ComponentCard>
      ) : (
        <ComponentCard
          title="Quản lý kết nối Attendance"
          desc="Kiểm tra trạng thái đồng bộ Unit, người dùng và lớp học phần sang hệ thống điểm danh."
          action={
            <Link className="button button--primary" to="/integration">
              <FiRefreshCw className="h-4 w-4" /> Mở trang tích hợp
            </Link>
          }
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex items-start gap-4 rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-white/[0.02]">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400">
                <FiRefreshCw className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-gray-800 dark:text-white/90">
                  Đồng bộ dữ liệu học vụ
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
                  Theo dõi nhật ký gọi API, kiểm tra đồng bộ Tag/Unit và xử lý các lỗi kết nối nếu có.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-4 rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-white/[0.02]">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-success-50 text-success-600 dark:bg-success-500/15 dark:text-success-500">
                <FiBookOpen className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-gray-800 dark:text-white/90">
                  Quản trị danh mục đào tạo
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
                  Quản lý cơ cấu đơn vị, học kỳ, học phần, lớp học phần và cơ sở vật chất (tòa nhà, phòng học).
                </p>
                <Link
                  to="/admin"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-500 hover:text-brand-600"
                >
                  Đi tới Quản trị đào tạo <FiArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </ComponentCard>
      )}
    </div>
  );
}
