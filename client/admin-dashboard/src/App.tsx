import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useNavigate,
} from 'react-router-dom';
import type { ReactNode } from 'react';
import { lazy, Suspense } from 'react';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { useAuth } from './hooks/useAuth';
import { ROUTE_PATHS } from './routes/paths';
import DashboardSidebar from './components/DashboardSidebar';
import { DashboardLayout } from './components/layout/DashboardLayout';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const AbsenceStatisticsPage = lazy(
  () => import('./pages/AbsenceStatisticsPage'),
);
const SessionDetailPage = lazy(() => import('./pages/SessionDetailPage'));
const SessionsPage = lazy(() => import('./pages/SessionsPage'));
const SessionCreatePage = lazy(() => import('./pages/SessionCreatePage'));
const SessionEditPage = lazy(() => import('./pages/SessionEditPage'));
const LocationRegistryPage = lazy(() => import('./pages/LocationRegistryPage'));
const CourseSectionsPage = lazy(() => import('./pages/CourseSectionsPage'));
const DevicesPage = lazy(() => import('./pages/DevicesPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const MyCoursesPage = lazy(() => import('./pages/MyCoursesPage'));
const ChangePasswordPage = lazy(() => import('./pages/ChangePasswordPage'));
const OrganizerAbsenceStatisticsPage = lazy(
  () => import('./pages/OrganizerAbsenceStatisticsPage'),
);
const ProfilePage = lazy(() => import('./pages/ProfilePage'));

function PageLoadingState() {
  return (
    <div className="grid min-h-screen place-items-center text-sm text-slate-500">
      Đang tải trang...
    </div>
  );
}

function ProtectedRoute({
  children,
  allowMustChangePassword = false,
}: {
  children: ReactNode;
  allowMustChangePassword?: boolean;
}) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <div>Đang kiểm tra đăng nhập...</div>;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (user.mustChangePassword && !allowMustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }
  if (!user.mustChangePassword && allowMustChangePassword) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}

function AdminOnlyRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth();

  if (user?.role !== 'admin') {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}

function OrganizerOnlyRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth();

  if (user?.role !== 'organizer') {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}

function StaffOnlyRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth();

  if (user?.role !== 'admin' && user?.role !== 'organizer') {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}

function AbsenceStatisticsRoute() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const StatisticsPage =
    user?.role === 'organizer'
      ? OrganizerAbsenceStatisticsPage
      : AbsenceStatisticsPage;

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex h-dvh overflow-hidden">
      <DashboardSidebar user={user} onLogout={handleLogout} />
      <main className="min-h-0 min-w-0 flex-1 overflow-hidden">
        <StatisticsPage />
      </main>
    </div>
  );
}

function App() {
  return (
    <BrowserRouter>
      <ToastContainer position="top-right" autoClose={3000} />

      <Suspense fallback={<PageLoadingState />}>
        <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path={ROUTE_PATHS.forgotPassword}
          element={<ForgotPasswordPage />}
        />
        <Route
          path="/change-password"
          element={
            <ProtectedRoute allowMustChangePassword>
              <ChangePasswordPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <DashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path={ROUTE_PATHS.absenceStatistics}
          element={
            <ProtectedRoute>
              <StaffOnlyRoute>
                <AbsenceStatisticsRoute />
              </StaffOnlyRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/my-courses"
          element={
            <ProtectedRoute>
              <OrganizerOnlyRoute>
                <MyCoursesPage />
              </OrganizerOnlyRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/my-courses/:sectionId"
          element={
            <ProtectedRoute>
              <OrganizerOnlyRoute>
                <MyCoursesPage />
              </OrganizerOnlyRoute>
            </ProtectedRoute>
          }
        />
        <Route element={<DashboardLayout />}>
          <Route
            path={ROUTE_PATHS.attendanceSessions}
            element={
              <ProtectedRoute>
                <StaffOnlyRoute>
                  <SessionsPage />
                </StaffOnlyRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path={ROUTE_PATHS.attendanceSessionDetail}
            element={
              <ProtectedRoute>
                <SessionDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path={ROUTE_PATHS.attendanceSessionCreate}
            element={
              <ProtectedRoute>
                <OrganizerOnlyRoute>
                  <SessionCreatePage />
                </OrganizerOnlyRoute>
              </ProtectedRoute>
            }
          />
          <Route
            path={ROUTE_PATHS.attendanceSessionEdit}
            element={
              <ProtectedRoute>
                <OrganizerOnlyRoute>
                  <SessionEditPage />
                </OrganizerOnlyRoute>
              </ProtectedRoute>
            }
          />
        </Route>
        <Route
          path={ROUTE_PATHS.locationRegistry}
          element={
            <ProtectedRoute>
              <LocationRegistryPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/course-sections"
          element={
            <ProtectedRoute>
              <CourseSectionsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/users"
          element={
            <ProtectedRoute>
              <AdminOnlyRoute>
                <UsersPage />
              </AdminOnlyRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/devices"
          element={
            <ProtectedRoute>
              <AdminOnlyRoute>
                <DevicesPage />
              </AdminOnlyRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/profile"
          element={
            <ProtectedRoute>
              <ProfilePage />
            </ProtectedRoute>
          }
        />

        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
