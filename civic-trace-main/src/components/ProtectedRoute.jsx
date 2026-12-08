import { Navigate, useLocation } from 'react-router-dom';
import { useAppState } from '../context/AppStateContext.jsx';
import { USER_ROLES } from '../utils/civicConstants.js';

/**
 * ProtectedRoute guards workspace routes by role.
 *
 * These are frontend-only UX guards. Django REST Framework enforces real
 * permissions on the backend; this layer never treats client-controlled
 * data as a source of authorization.
 *
 * While the authentication session is still being restored (isAuthLoading),
 * a neutral loading state is shown so protected pages are not briefly
 * visible before auth state is resolved.
 *
 * allowedRoles: array of roles permitted to enter (e.g. ['resident'],
 *   ['authority'], ['admin'], or ['authority', 'admin']).
 * redirectTo: fallback path when access is denied (defaults to '/login').
 */
export function ProtectedRoute({ children, allowedRoles = [], redirectTo = '/login' }) {
  const { currentUser, isAuthenticated, isAuthLoading } = useAppState();
  const location = useLocation();

  // Do not render protected content until session restoration has resolved.
  if (isAuthLoading) {
    return null;
  }

  const userRole = currentUser ? currentUser.role : null;
  const hasAccess = isAuthenticated && allowedRoles.includes(userRole);

  if (!isAuthenticated) {
    return <Navigate to={redirectTo} replace state={{ from: location }} />;
  }

  if (!hasAccess) {
    return <Navigate to={redirectTo} replace state={{ from: location, denied: true }} />;
  }

  return children;
}

/**
 * AuthRoute redirects authenticated users away from public-only pages
 * (login, register) to their appropriate workspace.
 *
 * While auth is loading, shows null to avoid flashing login pages.
 */
export function AuthRoute({ children }) {
  const { currentUser, isAuthenticated, isAuthLoading } = useAppState();
  const location = useLocation();

  if (isAuthLoading) {
    return null;
  }

  if (isAuthenticated) {
    const role = currentUser.role;
    const target =
      role === USER_ROLES.ADMIN ? '/admin' : role === USER_ROLES.AUTHORITY ? '/authority' : '/dashboard';
    return <Navigate to={target} replace state={{ from: location }} />;
  }

  return children;
}
