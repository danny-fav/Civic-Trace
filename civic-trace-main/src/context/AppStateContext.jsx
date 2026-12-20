import { createContext, useContext, useState, useCallback, useEffect } from 'react';
import {
  getCsrfToken,
  authApi,
  reportsApi,
  notificationsApi,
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
  const [unreadCount, setUnreadCount] = useState(0);

  const isAuthenticated = Boolean(accessToken && currentUser);

  // Register the automatic refresh handler used by the API client on 401.
  // Keeps the in-memory access token fresh without exposing it elsewhere.
  useEffect(() => {
    setRefreshAuthHandler(async () => {
      const csrfToken = await getCsrfToken();
      const data = await authApi.refresh(csrfToken);
      setAccessToken(data.access);
      return data.access;
    });
    return () => setRefreshAuthHandler(null);
  }, []);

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
      // Refresh failed (no cookie / invalid / expired, network error, etc.)
      // Treat as logged out; do not show protected content. A 401 here
      // usually means there is no session to restore (first visit), not
      // an expired one, so no banner is shown.
      setAccessToken(null);
      setCurrentUser(null);
      setUnreadCount(0);
      setAuthError(null);
    } finally {
      setIsAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    initAuth();
  }, [initAuth]);

  const login = useCallback(
    async (credentials) => {
      try {
        const csrfToken = await getCsrfToken();
        const data = await authApi.login(credentials, csrfToken);
        setAccessToken(data.access);
        const user = await authApi.me(data.access);
        setCurrentUser(user);
        setAuthError(null);
        return { success: true, user, access: data.access };
      } catch (err) {
        setAccessToken(null);
        setCurrentUser(null);
        setUnreadCount(0);
        setAuthError(
          err.status === 403
            ? 'Your account has been suspended.'
            : err.status === 400 || err.status === 401
              ? 'Invalid email or password.'
              : 'Unable to sign in. Please try again.'
        );
        throw err;
      }
    },
    []
  );

  const register = useCallback(
    async (credentials) => {
      try {
        const data = await authApi.register({
          email: credentials.email,
          password: credentials.password,
          password_confirm: credentials.confirmPassword,
          name: credentials.fullName ?? credentials.name ?? '',
          state: credentials.state ?? '',
          lga: credentials.lga ?? '',
        });
        setAuthError(null);
        return { success: true, ...data };
      } catch (err) {
        const fieldError = err.data
          ? Object.values(err.data).flat().find((value) => typeof value === 'string' && value)
          : null;
        setAuthError(fieldError || 'Unable to create account. Please try again.');
        throw err;
      }
    },
    []
  );

  const logout = useCallback(
    async () => {
      try {
        if (accessToken) {
          const csrfToken = await getCsrfToken();
          await authApi.logout(accessToken, csrfToken);
        }
      } catch {
        // Ignore logout errors; clear local state regardless
      } finally {
        setAccessToken(null);
        setCurrentUser(null);
        setUnreadCount(0);
        setAuthError(null);
      }
    },
    [accessToken]
  );

  /**
   * Fetch the authoritative unread notification count from the backend.
   * Fails quietly (returns null) so background polling never disrupts UI.
   */
  const refreshUnreadCount = useCallback(async () => {
    if (!accessToken) {
      setUnreadCount(0);
      return 0;
    }
    try {
      const data = await notificationsApi.unreadCount(accessToken);
      const count = Number.isFinite(data?.unread_count) ? data.unread_count : 0;
      setUnreadCount(count);
      return count;
    } catch {
      return null;
    }
  }, [accessToken]);

  // Load unread count when auth becomes available, refresh on focus and
  // every 60 seconds while signed in.
  useEffect(() => {
    if (!isAuthenticated) {
      setUnreadCount(0);
      return undefined;
    }
    refreshUnreadCount();
    const intervalId = window.setInterval(refreshUnreadCount, 60000);
    const handleFocus = () => refreshUnreadCount();
    window.addEventListener('focus', handleFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
    };
  }, [isAuthenticated, refreshUnreadCount]);

  const updateProfile = useCallback(
    async (updates) => {
      const data = await authApi.meUpdate(updates, accessToken);
      setCurrentUser(data);
      return data;
    },
    [accessToken]
  );

  const changePassword = useCallback(
    async (payload) => {
      return authApi.changePassword(payload, accessToken);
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

  const value = {
    unreadCount,
    refreshUnreadCount,
    currentUser,
    accessToken,
    isAuthenticated,
    isAuthLoading,
    authError,
    login,
    register,
    logout,
    updateProfile,
    changePassword,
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
