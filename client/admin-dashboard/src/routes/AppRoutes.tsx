import { Navigate, Route, Routes } from 'react-router-dom';

import { DashboardLayout } from '../components/layout/DashboardLayout';
import { LoadingState } from '../components/ui/DataState';
import AdminManagementPage from '../pages/AdminManagementPage';
import AttendanceReviewsPage from '../pages/AttendanceReviewsPage';
import DevicesPage from '../pages/DevicesPage';
import ActivityPage from '../pages/ActivityPage';
import RiskPage from '../pages/RiskPage';
import DashboardPage from '../pages/DashboardPage';
import LoginPage from '../pages/LoginPage';
import NotFoundPage from '../pages/NotFoundPage';
import SessionCreatePage from '../pages/SessionCreatePage';
import SessionDetailPage from '../pages/SessionDetailPage';
import SessionEditPage from '../pages/SessionEditPage';
import SessionsPage from '../pages/SessionsPage';
import StatisticsPage from '../pages/StatisticsPage';
import TagsPage from '../pages/TagsPage';
import { getDefaultRoute } from '../config/navigation';
import { useAuth } from '../hooks/useAuth';
import ProtectedRoute from './ProtectedRoute';
import { ROUTE_PATHS } from './paths';

/** `/` đưa người dùng tới trang chủ được phép nếu đã đăng nhập, ngược lại về login. */
const LandingRedirect = () => {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="grid min-h-screen place-items-center">
        <LoadingState />
      </div>
    );
  }

  return (
    <Navigate to={user ? getDefaultRoute(user) : ROUTE_PATHS.login} replace />
  );
};

const AppRoutes = () => (
  <Routes>
    <Route path={ROUTE_PATHS.login} element={<LoginPage />} />

    <Route element={<ProtectedRoute />}>
      <Route element={<DashboardLayout />}>
        <Route path={ROUTE_PATHS.overview} element={<DashboardPage />} />

        <Route
          path={ROUTE_PATHS.adminManagement}
          element={<AdminManagementPage />}
        />
        <Route
          path={ROUTE_PATHS.users}
          element={<Navigate to={ROUTE_PATHS.adminManagement} replace />}
        />
        <Route
          path={ROUTE_PATHS.units}
          element={
            <Navigate to={ROUTE_PATHS.adminManagement + '?tab=units'} replace />
          }
        />

        <Route path={ROUTE_PATHS.devices} element={<DevicesPage />} />
        <Route path={ROUTE_PATHS.activity} element={<ActivityPage />} />
        <Route path={ROUTE_PATHS.risk} element={<RiskPage />} />
        <Route
          path={ROUTE_PATHS.attendanceSessions}
          element={<SessionsPage />}
        />
        <Route path={ROUTE_PATHS.statistics} element={<StatisticsPage />} />

        <Route path={ROUTE_PATHS.tags} element={<TagsPage />} />
        <Route
          path={ROUTE_PATHS.attendanceReviews}
          element={<AttendanceReviewsPage />}
        />
        <Route
          path={ROUTE_PATHS.attendanceSessionCreate}
          element={<SessionCreatePage />}
        />
        <Route
          path={ROUTE_PATHS.attendanceSessionEdit}
          element={<SessionEditPage />}
        />

        {/* Giữ bookmark cũ hoạt động sau khi bản ghi được gom vào chi tiết phiên. */}
        <Route
          path={ROUTE_PATHS.attendanceRecords}
          element={<Navigate to={ROUTE_PATHS.attendanceSessions} replace />}
        />

        <Route
          path={ROUTE_PATHS.attendanceSessionDetail}
          element={<SessionDetailPage />}
        />

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Route>

    <Route path="/" element={<LandingRedirect />} />
  </Routes>
);

export default AppRoutes;
