import { createContext, useContext, useMemo, useState, useCallback, useEffect } from 'react';
import {
  getCsrfToken,
  authApi,
  reportsApi,
  setRefreshAuthHandler,
} from '../services/civicService.js';

const AppStateContext = createContext(null);

/**
 * AppStateProvider manages backend-derived authentication and a minimal
 * notification store. Non-auth data (reports, users, organizations,
 * categories, activity log) is fetched live from backend APIs per page
 * rather than held as mock context state.
 *
 * Authentication state is derived exclusively from the Django backend:
 * - Access token held in memory only (never localStorage/sessionStorage)
 * - Refresh token held in backend-managed HttpOnly cookie
 * - Session restored on mount via POST /api/v1/auth/refresh/
 * - User profile retrieved via GET /api/v1/auth/me/
 */
export function AppStateProvider({ children }) {
  // --- Auth state (backend-derived) ---
  const [accessToken, setAccessToken] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [authError, setAuthError] = useState(null);
  const [notifications, setNotifications] = useState([]);

  const isAuthenticated = Boolean(accessToken && currentUser);

  /**
   * Session restoration on application startup.
   * 1. Obtain CSRF token.
   * 2. Attempt refresh via POST /api/v1/auth/refresh/ (uses HttpOnly cookie).
   * 3. On success, store access token and fetch /api/v1/auth/me/.
   * 4. On failure, treat user as logged out.
   */
  const initAuth = useCallback(async () => {
    setIsAuthLoading(true);
    setAuthError(null);
    try {
      const csrfToken = await getCsrfToken();
      await authApi.refresh(csrfToken).then(async (data) => {
        setAccessToken(data.access);
        const user = await authApi.me(data.access);
        setCurrentUser(user);
        setAuthError(null);
      });
    } catch (err) {
      // Refresh failed (invalid/expired cookie, network error, etc.)
      // Treat as logged out; do not show protected content.
      setAccessToken(null);
      setCurrentUser(null);
      setAuthError(
        err.status === 401 ? 'Session expired. Please sign in again.' : null
      );
    } finally {
      setIsAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    initAuth();
  }, [initAuth]);

  const login = useCallback(
    async (credentials, csrfToken) => {
      const data = await authApi.login(credentials, csrfToken);
      setAccessToken(data.access);
      const user = await authApi.me(data.access);
      setCurrentUser(user);
      setAuthError(null);
      return data;
    },
    []
  );

  const register = useCallback(
    async (credentials) => {
      const data = await authApi.register(credentials);
      return data;
    },
    []
  );

  const logout = useCallback(
    async (csrfToken) => {
      try {
        if (accessToken) {
          await authApi.logout(accessToken, csrfToken);
        }
      } catch {
        // Ignore logout errors; clear local state regardless
      } finally {
        setAccessToken(null);
        setCurrentUser(null);
        setAuthError(null);
      }
    },
    [accessToken]
  );

  const updateProfile = useCallback(
    async (updates) => {
      const data = await authApi.meUpdate(updates, accessToken);
      setCurrentUser(data);
      return data;
    },
    [accessToken]
  );

  const toggleSupportReport = useCallback(
    async (reportId) => {
      const data = await reportsApi.toggleSupport(reportId, accessToken);
      return data;
    },
    [accessToken]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const value = {
    notifications,
    unreadCount,
    currentUser,
    accessToken,
    isAuthenticated,
    isAuthLoading,
    authError,
    login,
    register,
    logout,
    updateProfile,
    toggleSupportReport,
  };

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useAppState() {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used inside AppStateProvider');
  }
  return ctx;
}
