import { useEffect, useState } from 'react';
import {
  FiArrowRight,
  FiBookOpen,
  FiLayers,
  FiMapPin,
  FiRefreshCw,
  FiUsers,
} from 'react-icons/fi';
import { Link } from 'react-router-dom';
import { lmsApi } from '../../api/lms-api';
import { AsyncState } from '../../components/async-state';
import { Badge } from '../../components/ui/badge';
import { ComponentCard } from '../../components/ui/component-card';
import { PageBreadcrumb } from '../../components/ui/page-breadcrumb';
import type { Building, LmsUser } from '../../types';

export function DashboardPage() {
  const [users, setUsers] = useState<LmsUser[]>([]);
  const [unitCount, setUnitCount] = useState(0);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  function load() {
    setLoading(true);
    setError('');
    Promise.all([
      lmsApi.userProfiles(),
      lmsApi.units(),
      lmsApi.adminBuildings(),
    ])
      .then(([nextUsers, nextUnits, nextBuildings]) => {
        setUsers(nextUsers);
        setUnitCount(nextUnits.length);
        setBuildings(nextBuildings);
      })
      .catch((reason) =>
        setError(
          reason instanceof Error ? reason.message : 'Không thể tải tổng quan',
        ),
      )
      .finally(() => setLoading(false));
  }

  useEffect(load, []);
  if (loading)
    return <AsyncState kind="loading" message="Đang tải tổng quan hệ thống…" />;
  if (error) return <AsyncState kind="error" message={error} onRetry={load} />;

  const lecturerCount = users.filter((user) => user.role === 'lecturer').length;
  const totalStudents = users.filter((user) => user.role === 'student').length;

  return (
    <div className="space-y-6">
      <PageBreadcrumb
        pageTitle="Tổng quan hệ thống"
        crumbs={[{ label: 'DLU LMS' }, { label: 'Tổng quan' }]}
      />

      {/* TailAdmin Metric Cards */}
      <section
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
        aria-label="Tổng quan"
      >
        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400">
            <FiUsers className="h-6 w-6" />
          </div>
          <div className="mt-4 flex items-end justify-between">
            <div>
              <span className="text-sm text-gray-500 dark:text-gray-400">
                Người dùng
              </span>
              <h3 className="mt-1 text-2xl font-bold text-gray-800 dark:text-white/90">
                {users.length}
              </h3>
            </div>
            <Badge color="primary">LMS</Badge>
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-white/[0.03]">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-success-50 text-success-600 dark:bg-success-500/15 dark:text-success-500">
            <FiBookOpen className="h-6 w-6" />
          </div>
          <div className="mt-4 flex items-end justify-between">
            <div>
              <span className="text-sm text-gray-500 dark:text-gray-400">
                Giảng viên
              </span>
              <h3 className="mt-1 text-2xl font-bold text-gray-800 dark:text-white/90">
                {lecturerCount}
              </h3>
            </div>
            <Badge color="success">{totalStudents} sinh viên</Badge>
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
            <FiLayers className="h-6 w-6" />
          </div>
          <div className="mt-4 flex items-end justify-between">
            <div>
              <span className="text-sm text-gray-500 dark:text-gray-400">
                Đơn vị
              </span>
              <h3 className="mt-1 text-2xl font-bold text-gray-800 dark:text-white/90">
                {unitCount}
              </h3>
            </div>
            <Link
              to="/admin?section=units"
              className="text-xs font-medium text-brand-500 hover:text-brand-600 dark:text-brand-400"
            >
              Quản lý →
            </Link>
          </div>
        </div>
      </section>

      {/* Main Action Section */}
      <ComponentCard
        title="Quản lý kết nối Attendance"
        desc="Kiểm tra trạng thái đồng bộ đơn vị và người dùng sang hệ thống điểm danh."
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
                Theo dõi nhật ký gọi API, kiểm tra đồng bộ Tag/Unit và xử lý các
                lỗi kết nối nếu có.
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
                Quản lý người dùng, tài khoản, quyền điểm danh, đơn vị, học kỳ
                và cơ sở vật chất.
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
    </div>
  );
}
