import { useEffect, useState } from 'react';
import {
  FiArrowRight,
  FiBookOpen,
  FiMapPin,
  FiRefreshCw,
  FiUsers,
} from 'react-icons/fi';
import { Link } from 'react-router-dom';
import { lmsApi } from '../../api/lms-api';
import { useAuth } from '../../app/auth-provider';
import { AsyncState } from '../../components/async-state';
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
  if (error) return <AsyncState kind="error" message={error} onRetry={load} />;

  const lecturerCount = new Set(courses.map((course) => course.lecturerCode))
    .size;

  return (
    <>
      <section className="welcome-banner">
        <div className="welcome-banner__content">
          <p className="eyebrow">Học kỳ 1 · Cổng học vụ DLU</p>
          <h1>Xin chào, {user?.fullname}</h1>
          <p>
            {user?.role === 'lecturer'
              ? 'Tạo nhanh phiên điểm danh GPS hoặc truy cập lớp học phần để xem báo cáo chuyên cần.'
              : 'Theo dõi dữ liệu học vụ và trạng thái đồng bộ với hệ thống điểm danh Attendance.'}
          </p>
        </div>
        <div className="welcome-banner__actions">
          <Link className="button button--light" to="/courses">
            <FiBookOpen aria-hidden="true" /> Xem lớp học
          </Link>
          <Link className="button button--ghost-light" to="/integration">
            <FiRefreshCw aria-hidden="true" /> Tích hợp
          </Link>
        </div>
      </section>

      <section className="stats-grid" aria-label="Tổng quan">
        <Link className="stat-card stat-card--lead" to="/courses">
          <FiBookOpen aria-hidden="true" />
          <div>
            <b>{courses.length}</b>
            <span>Lớp học đang hoạt động</span>
          </div>
        </Link>
        <div className="stat-card">
          <FiUsers aria-hidden="true" />
          <div>
            <b>{lecturerCount}</b>
            <span>Giảng viên phụ trách</span>
          </div>
        </div>
        <div className="stat-card stat-card--info">
          <FiMapPin aria-hidden="true" />
          <div>
            <b>{buildings.length}</b>
            <span>Tòa nhà có tọa độ GPS</span>
          </div>
        </div>
      </section>

      <section className="content-section">
        <header className="section-header">
          <div>
            <p className="eyebrow">Thao tác nhanh</p>
            <h2>
              {user?.role === 'lecturer'
                ? 'Tạo phiên điểm danh chung'
                : 'Quản lý kết nối Attendance'}
            </h2>
          </div>
          {user?.role === 'admin' && (
            <Link to="/integration">
              Mở tích hợp <FiArrowRight aria-hidden="true" />
            </Link>
          )}
        </header>
        {user?.role === 'lecturer' && attendanceOptions ? (
          <GeneralSessionForm
            buildings={buildings}
            options={attendanceOptions}
          />
        ) : (
          <div className="admin-action-card">
            <FiRefreshCw aria-hidden="true" />
            <div>
              <h3>Đồng bộ dữ liệu học vụ</h3>
              <p>
                Kiểm tra trạng thái Unit, người dùng và lớp học trước khi gửi
                sang Attendance.
              </p>
            </div>
            <Link className="button button--primary" to="/integration">
              Đến trang tích hợp <FiArrowRight aria-hidden="true" />
            </Link>
          </div>
        )}
      </section>
    </>
  );
}
