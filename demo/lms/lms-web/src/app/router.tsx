import { Navigate, Route, Routes } from 'react-router-dom';
import { AsyncState } from '../components/async-state';
import { AdminPage } from '../features/admin/admin-page';
import { AttendanceSummaryPage } from '../features/attendance/attendance-summary-page';
import { CreateSessionPage } from '../features/attendance/create-session-page';
import { GeneralSessionPage } from '../features/attendance/general-session-form';
import { SessionPage } from '../features/attendance/session-page';
import { LoginPage } from '../features/auth/login-page';
import { CourseDetailPage } from '../features/courses/course-detail-page';
import { CoursesPage } from '../features/courses/courses-page';
import { DashboardPage } from '../features/dashboard/dashboard-page';
import { IntegrationPage } from '../features/integration/integration-page';
import { TimetablePage } from '../features/timetable/timetable-page';
import { AppShell } from './app-shell';
import { useAuth } from './auth-provider';

export function AppRouter() {
  const { user, loading } = useAuth();
  if (loading)
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 p-6 dark:bg-gray-900">
        <AsyncState kind="loading" message="Đang khôi phục phiên đăng nhập…" />
      </div>
    );
  const webUser = user?.role === 'admin' || user?.role === 'lecturer';
  return (
    <Routes>
      <Route
        path="/login"
        element={webUser ? <Navigate to="/" replace /> : <LoginPage />}
      />
      <Route
        element={webUser ? <AppShell /> : <Navigate to="/login" replace />}
      >
        {user?.role === 'admin' && (
          <>
            <Route index element={<DashboardPage />} />
            <Route path="admin" element={<AdminPage />} />
            <Route path="integration" element={<IntegrationPage />} />
          </>
        )}
        {user?.role === 'lecturer' && (
          <>
            <Route index element={<Navigate to="/courses" replace />} />
            <Route path="general-session" element={<GeneralSessionPage />} />
            <Route path="courses" element={<CoursesPage />} />
            <Route path="courses/:classId" element={<CourseDetailPage />} />
            <Route
              path="courses/:classId/report"
              element={<AttendanceSummaryPage />}
            />
            <Route
              path="courses/:classId/create-session"
              element={<CreateSessionPage />}
            />
            <Route path="timetable" element={<TimetablePage />} />
            <Route path="attendance/:externalId" element={<SessionPage />} />
          </>
        )}
      </Route>
      <Route
        path="*"
        element={<Navigate to={webUser ? '/' : '/login'} replace />}
      />
    </Routes>
  );
}
