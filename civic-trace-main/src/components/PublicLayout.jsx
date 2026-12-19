import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { useTheme } from '../context/ThemeContext.jsx';
import { useAppState } from '../context/AppStateContext.jsx';
import { USER_ROLES } from '../utils/civicConstants.js';
import { OfflineBanner } from './OfflineBanner.jsx';

export function PublicLayout({ children }) {
  const { theme, toggleTheme } = useTheme();
  const { currentUser } = useAppState();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  const workspacePath =
    currentUser?.role === USER_ROLES.ADMIN
      ? '/admin'
      : currentUser?.role === USER_ROLES.AUTHORITY
      ? '/authority'
      : '/dashboard';

  const navLinkClass = ({ isActive }) =>
    `px-3 py-1.5 rounded text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
      isActive
        ? 'text-[#102A43] dark:text-[#F2F6F8] bg-[#E2E8F0]/70 dark:bg-[#30414D]/70 font-semibold'
        : 'text-[#64748B] dark:text-[#A6B4BF] hover:text-[#102A43] dark:hover:text-[#F2F6F8]'
    }`;

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F7F8] dark:bg-[#101820] text-[#102A43] dark:text-[#F2F6F8]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded focus:bg-[#168C83] focus:text-white dark:focus:bg-[#35B8A9] dark:focus:text-[#101820] focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>
      <header className="sticky top-0 z-40 h-16 bg-white dark:bg-[#192630] border-b border-[#E2E8F0] dark:border-[#30414D]">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <Link
            to="/"
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <span
              className="w-7 h-7 rounded bg-[#102A43] dark:bg-[#35B8A9] text-white dark:text-[#101820] flex items-center justify-center font-bold text-sm tracking-tight"
              aria-hidden="true"
            >
              CT
            </span>
            <span className="text-lg font-bold tracking-tight text-[#102A43] dark:text-[#F2F6F8]">
              CivicTrace
            </span>
          </Link>

          {/* Zone 2: Concise Navigation Links */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-1">
            <NavLink to="/" end className={navLinkClass}>
              Home
            </NavLink>
            <NavLink to="/reports" className={navLinkClass}>
              Explore reports
            </NavLink>
            <NavLink to="/about" className={navLinkClass}>
              About
            </NavLink>
            {currentUser ? (
              <NavLink to={workspacePath} className={navLinkClass}>
                Workspace
              </NavLink>
            ) : (
              <NavLink to="/login" className={navLinkClass}>
                Sign in
              </NavLink>
            )}
          </nav>

          {/* Zone 3: Primary Action & Theme Toggle */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="p-2 rounded border border-[#E2E8F0] dark:border-[#30414D] text-[#263746] dark:text-[#A6B4BF] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] transition-colors"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <Link
              to="/reports/new"
              className="hidden sm:inline-flex items-center justify-center px-4 py-2 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:hover:bg-[#2aa395] text-white dark:text-[#101820] text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              Report an issue
            </Link>

            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileOpen}
              className="md:hidden p-2 rounded border border-[#E2E8F0] dark:border-[#30414D] text-[#102A43] dark:text-[#F2F6F8]"
            >
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Menu Drawer */}
        {mobileOpen && (
          <div className="md:hidden bg-white dark:bg-[#192630] border-b border-[#E2E8F0] dark:border-[#30414D] px-4 py-4 space-y-2 shadow-md">
            <nav aria-label="Mobile navigation" className="flex flex-col space-y-1">
              <Link
                to="/"
                onClick={() => setMobileOpen(false)}
                className={`px-3 py-2.5 rounded text-sm font-medium ${
                  location.pathname === '/'
                    ? 'bg-[#F5F7F8] dark:bg-[#101820] text-[#102A43] dark:text-[#F2F6F8] font-semibold'
                    : 'text-[#263746] dark:text-[#A6B4BF]'
                }`}
              >
                Home
              </Link>
              <Link
                to="/reports"
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2.5 rounded text-sm font-medium text-[#263746] dark:text-[#A6B4BF]"
              >
                Explore reports
              </Link>
              <Link
                to="/about"
                onClick={() => setMobileOpen(false)}
                className="px-3 py-2.5 rounded text-sm font-medium text-[#263746] dark:text-[#A6B4BF]"
              >
                About
              </Link>
              {currentUser ? (
                <Link
                  to={workspacePath}
                  onClick={() => setMobileOpen(false)}
                  className="px-3 py-2.5 rounded text-sm font-medium text-[#168C83] dark:text-[#35B8A9]"
                >
                  Open Workspace ({currentUser.role})
                </Link>
              ) : (
                <Link
                  to="/login"
                  onClick={() => setMobileOpen(false)}
                  className="px-3 py-2.5 rounded text-sm font-medium text-[#263746] dark:text-[#A6B4BF]"
                >
                  Sign in
                </Link>
              )}
              <Link
                to="/reports/new"
                onClick={() => setMobileOpen(false)}
                className="mt-2 px-4 py-2.5 rounded bg-[#168C83] dark:bg-[#35B8A9] text-white dark:text-[#101820] text-sm font-semibold text-center"
              >
                Report an issue
              </Link>
            </nav>
          </div>
        )}
      </header>

      <OfflineBanner />

      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        {children}
      </main>

      <footer className="bg-white dark:bg-[#192630] border-t border-[#E2E8F0] dark:border-[#30414D] py-10 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 pb-8 border-b border-[#E2E8F0] dark:border-[#30414D]">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded bg-[#102A43] dark:bg-[#35B8A9] text-white dark:text-[#101820] flex items-center justify-center font-bold text-xs">
                  CT
                </span>
                <span className="text-base font-bold text-[#102A43] dark:text-[#F2F6F8]">
                  CivicTrace
                </span>
              </div>
              <p className="text-sm font-medium text-[#168C83] dark:text-[#35B8A9]">
                Your community. Your voice. Visible change.
              </p>
              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] leading-relaxed">
                Public infrastructure accountability platform enabling residents across Nigeria to
                document issues, corroborate local priorities, and track agency responses.
              </p>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#102A43] dark:text-[#F2F6F8] mb-3">
                Platform
              </h3>
              <ul className="space-y-2 text-sm text-[#64748B] dark:text-[#A6B4BF]">
                <li>
                  <Link to="/reports" className="hover:text-[#168C83] dark:hover:text-[#35B8A9]">
                    Explore reports
                  </Link>
                </li>
                <li>
                  <Link to="/reports/new" className="hover:text-[#168C83] dark:hover:text-[#35B8A9]">
                    Report an issue
                  </Link>
                </li>
                <li>
                  <Link to="/about" className="hover:text-[#168C83] dark:hover:text-[#35B8A9]">
                    About CivicTrace
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#102A43] dark:text-[#F2F6F8] mb-3">
                Workspaces
              </h3>
              <ul className="space-y-2 text-sm text-[#64748B] dark:text-[#A6B4BF]">
                <li>
                  <Link to="/login" className="hover:text-[#168C83] dark:hover:text-[#35B8A9]">
                    Resident sign in
                  </Link>
                </li>
                <li>
                  <Link to="/register" className="hover:text-[#168C83] dark:hover:text-[#35B8A9]">
                    Resident registration
                  </Link>
                </li>
                <li>
                  <Link to="/authority" className="hover:text-[#168C83] dark:hover:text-[#35B8A9]">
                    Authority portal
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#102A43] dark:text-[#F2F6F8] mb-3">
                Governance &amp; Legal
              </h3>
              <ul className="space-y-2 text-sm text-[#64748B] dark:text-[#A6B4BF]">
                <li>
                  <Link to="/about#contact" className="hover:text-[#168C83] dark:hover:text-[#35B8A9]">
                    Contact
                  </Link>
                </li>
                <li>
                  <Link to="/about#privacy" className="hover:text-[#168C83] dark:hover:text-[#35B8A9]">
                    Privacy Policy (NDPR)
                  </Link>
                </li>
                <li>
                  <Link to="/about#terms" className="hover:text-[#168C83] dark:hover:text-[#35B8A9]">
                    Terms of Use
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#64748B] dark:text-[#A6B4BF]">
            <p>© {new Date().getFullYear()} CivicTrace Nigeria. Public accountability platform.</p>
            <p>Built for transparent community accountability across Nigeria.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
