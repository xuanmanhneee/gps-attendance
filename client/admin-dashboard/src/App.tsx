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

const LoginPage = lazy(() => import('./pages/LoginPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const AbsenceStatisticsPage = lazy(
  () => import('./pages/AbsenceStatisticsPage'),
);
const SessionDetailPage = lazy(() => import('./pages/SessionDetailPage'));
const LocationRegistryPage = lazy(() => import('./pages/LocationRegistryPage'));
const CourseSectionsPage = lazy(() => import('./pages/CourseSectionsPage'));
const DevicesPage = lazy(() => import('./pages/DevicesPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));

function PageLoadingState() {
  return (
    <div className="grid min-h-screen place-items-center text-sm text-slate-500">
      Đang tải trang...
    </div>
  );
}

function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <div>Đang kiểm tra đăng nhập...</div>;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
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

function AbsenceStatisticsRoute() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex h-dvh overflow-hidden">
      <DashboardSidebar user={user} onLogout={handleLogout} />
      <main className="min-h-0 min-w-0 flex-1 overflow-hidden">
        <AbsenceStatisticsPage />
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
              <AdminOnlyRoute>
                <AbsenceStatisticsRoute />
              </AdminOnlyRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/sessions/:id"
          element={
            <ProtectedRoute>
              <SessionDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/locations"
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
          path="/devices"
          element={
            <ProtectedRoute>
              <DevicesPage />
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
