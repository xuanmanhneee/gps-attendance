import { isKnownPath, canVisit, getDefaultRoute } from '../config/navigation';
import { Navigate, Outlet, useLocation } from 'react-router-dom';

import { LoadingState } from '../components/ui/DataState';
import { useAuth } from '../hooks/useAuth';
import { ROUTE_PATHS } from './paths';

const ProtectedRoute = () => {
  const { pathname } = useLocation();
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="grid min-h-screen place-items-center">
        <LoadingState />
      </div>
    );
  }

  if (!user) {
    return <Navigate to={ROUTE_PATHS.login} replace />;
  }

  if (isKnownPath(pathname) && !canVisit(user, pathname))
    return <Navigate to={getDefaultRoute(user)} replace />;
  return <Outlet key={JSON.stringify(user)} />;
};

export default ProtectedRoute;
