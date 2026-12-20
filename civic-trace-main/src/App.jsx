import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext.jsx';
import { AppStateProvider, useAppState } from './context/AppStateContext.jsx';
import { PublicLayout } from './components/PublicLayout.jsx';
import { ProtectedRoute, AuthRoute } from './components/ProtectedRoute.jsx';
import { CivicChatBot } from './components/CivicChatBot.jsx';
import { USER_ROLES } from './utils/civicConstants.js';

import { HomePage } from './pages/public/HomePage.jsx';
import { ExploreReportsPage } from './pages/public/ExploreReportsPage.jsx';
import { ReportDetailsPage } from './pages/public/ReportDetailsPage.jsx';
import { SubmitReportPage } from './pages/public/SubmitReportPage.jsx';
import { AboutPage } from './pages/public/AboutPage.jsx';
import { LegalPage } from './pages/public/LegalPage.jsx';
import { LoginPage } from './pages/public/LoginPage.jsx';
import { RegisterPage } from './pages/public/RegisterPage.jsx';
import { ForgotPasswordPage } from './pages/public/ForgotPasswordPage.jsx';
import { ResetPasswordPage } from './pages/public/ResetPasswordPage.jsx';
import { AccountProfilePage } from './pages/public/AccountProfilePage.jsx';

import { ResidentDashboardPage } from './pages/resident/ResidentDashboardPage.jsx';
import { ResidentReportEditPage } from './pages/resident/ResidentReportEditPage.jsx';
import { ResidentReportsPage } from './pages/resident/ResidentReportsPage.jsx';
import { ResidentNotificationsPage } from './pages/resident/ResidentNotificationsPage.jsx';
import { ResidentProfilePage } from './pages/resident/ResidentProfilePage.jsx';
import { OrganizationOnboardingPage } from './pages/resident/OrganizationOnboardingPage.jsx';

import { AuthorityOverviewPage } from './pages/authority/AuthorityOverviewPage.jsx';
import { AuthorityQueuePage } from './pages/authority/AuthorityQueuePage.jsx';
import { AuthorityReportDetailPage } from './pages/authority/AuthorityReportDetailPage.jsx';
import { AuthorityActivityPage } from './pages/authority/AuthorityActivityPage.jsx';
import { AuthorityProfilePage } from './pages/authority/AuthorityProfilePage.jsx';

import { AdminOverviewPage } from './pages/admin/AdminOverviewPage.jsx';
import { AdminUsersPage } from './pages/admin/AdminUsersPage.jsx';
import { AdminOrganizationsPage } from './pages/admin/AdminOrganizationsPage.jsx';
import { AdminReportsPage } from './pages/admin/AdminReportsPage.jsx';
import { AdminCategoriesPage } from './pages/admin/AdminCategoriesPage.jsx';

import { NotFoundPage } from './pages/NotFoundPage.jsx';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

/**
 * AuthLoading is rendered while the authentication session is being
 * restored on application startup. It prevents protected pages from
 * flashing briefly before auth state is resolved.
 */
function AuthLoading() {
  return (
    <div className="min-h-screen bg-[#F5F7F8] dark:bg-[#101820] flex items-center justify-center">
      <div className="text-center">
        <div className="w-8 h-8 border-3 border-[#168C83] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">Restoring session…</p>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AppStateProvider>
        <AppRoutes />
      </AppStateProvider>
    </ThemeProvider>
  );
}

function AppRoutes() {
  const { isAuthLoading } = useAppState();

  return (
    <BrowserRouter>
          <ScrollToTop />
          <CivicChatBot />
          {/* While the session is being restored, show a neutral loading
              state so protected pages never flash before auth resolves. */}
          {isAuthLoading ? (
            <AuthLoading />
          ) : (
            <Routes>
              {/* Public Routes */}
              <Route
                path="/"
                element={
                  <PublicLayout>
                    <HomePage />
                  </PublicLayout>
                }
              />
              <Route
                path="/reports"
                element={
                  <PublicLayout>
                    <ExploreReportsPage />
                  </PublicLayout>
                }
              />
              <Route
                path="/reports/new"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.RESIDENT]}>
                    <PublicLayout>
                      <SubmitReportPage />
                    </PublicLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/reports/:id"
                element={
                  <PublicLayout>
                    <ReportDetailsPage />
                  </PublicLayout>
                }
              />
              <Route
                path="/reports/:id/edit"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.RESIDENT]}>
                    <PublicLayout>
                      <ResidentReportEditPage />
                    </PublicLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/about"
                element={
                  <PublicLayout>
                    <AboutPage />
                  </PublicLayout>
                }
              />
              <Route
                path="/legal/:document"
                element={
                  <PublicLayout>
                    <LegalPage />
                  </PublicLayout>
                }
              />
              <Route
                path="/login"
                element={
                  <AuthRoute>
                    <PublicLayout>
                      <LoginPage />
                    </PublicLayout>
                  </AuthRoute>
                }
              />
              <Route
                path="/register"
                element={
                  <AuthRoute>
                    <PublicLayout>
                      <RegisterPage />
                    </PublicLayout>
                  </AuthRoute>
                }
              />
              <Route
                path="/forgot-password"
                element={
                  <AuthRoute>
                    <PublicLayout>
                      <ForgotPasswordPage />
                    </PublicLayout>
                  </AuthRoute>
                }
              />
              <Route
                path="/reset-password"
                element={
                  <AuthRoute>
                    <PublicLayout>
                      <ResetPasswordPage />
                    </PublicLayout>
                  </AuthRoute>
                }
              />

              {/* Organization onboarding (residents and authority staff) */}
              <Route
                path="/onboarding/organization"
                element={
                  <ProtectedRoute
                    allowedRoles={[USER_ROLES.RESIDENT, USER_ROLES.AUTHORITY]}
                  >
                    <OrganizationOnboardingPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/profile"
                element={
                  <ProtectedRoute
                    allowedRoles={[USER_ROLES.RESIDENT, USER_ROLES.AUTHORITY, USER_ROLES.ADMIN]}
                  >
                    <PublicLayout>
                      <AccountProfilePage />
                    </PublicLayout>
                  </ProtectedRoute>
                }
              />

              {/* Resident Workspace (guest access denied) */}
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.RESIDENT]}>
                    <ResidentDashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dashboard/reports"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.RESIDENT]}>
                    <ResidentReportsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dashboard/notifications"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.RESIDENT]}>
                    <ResidentNotificationsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dashboard/profile"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.RESIDENT]}>
                    <ResidentProfilePage />
                  </ProtectedRoute>
                }
              />

              {/* Authority Workspace (guest & resident access denied) */}
              <Route
                path="/authority"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.AUTHORITY]}>
                    <AuthorityOverviewPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/authority/reports"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.AUTHORITY]}>
                    <AuthorityQueuePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/authority/reports/:id"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.AUTHORITY]}>
                    <AuthorityReportDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/authority/activity"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.AUTHORITY]}>
                    <AuthorityActivityPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/authority/profile"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.AUTHORITY]}>
                    <AuthorityProfilePage />
                  </ProtectedRoute>
                }
              />

              {/* Platform Administrator Workspace (guest, resident & authority access denied) */}
              <Route
                path="/admin"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.ADMIN]}>
                    <AdminOverviewPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/users"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.ADMIN]}>
                    <AdminUsersPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/organizations"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.ADMIN]}>
                    <AdminOrganizationsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/reports"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.ADMIN]}>
                    <AdminReportsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/categories"
                element={
                  <ProtectedRoute allowedRoles={[USER_ROLES.ADMIN]}>
                    <AdminCategoriesPage />
                  </ProtectedRoute>
                }
              />

              {/* 404 Catch-All */}
              <Route
                path="*"
                element={
                  <PublicLayout>
                    <NotFoundPage />
                  </PublicLayout>
                }
              />
            </Routes>
          )}
        </BrowserRouter>
      );
}
