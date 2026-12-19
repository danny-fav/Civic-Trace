import { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  Building2,
  ClipboardList,
  Compass,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PlusCircle,
  Search,
  ShieldCheck,
  Sun,
  Tag,
  User,
  Users,
  X,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext.jsx';
import { useAppState } from '../context/AppStateContext.jsx';
import { USER_ROLES } from '../utils/civicConstants.js';
import { OfflineBanner } from './OfflineBanner.jsx';

/**
 * DashboardLayout renders the sidebar/header shell for authenticated
 * workspaces. The active role is derived exclusively from the backend
 * authenticated user (currentUser.role). The demo role switcher has been
 * removed — role escalation is no longer possible from the frontend.
 *
 * roleScope prop is accepted for backward compatibility but ignored;
 * the backend role is the source of truth.
 */
export function DashboardLayout({ roleScope, title, subtitle, children }) {
  const { theme, toggleTheme } = useTheme();
  const { currentUser, unreadCount, logout } = useAppState();

  // Backend-confirmed role is the source of truth; ignore roleScope prop.
  const activeRole = currentUser?.role || 'resident';

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    if (!sidebarOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sidebarOpen]);

  const navConfig = {
    resident: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/reports', label: 'Explore', icon: Compass },
      { to: '/dashboard/reports', label: 'My reports', icon: ClipboardList },
      {
        to: '/dashboard/notifications',
        label: 'Notifications',
        icon: Bell,
        badge: unreadCount > 0 ? unreadCount : null,
      },
      {
        to: '/onboarding/organization',
        label: 'Organization access',
        icon: Building2,
      },
      { to: '/dashboard/profile', label: 'Profile', icon: User },
    ],
    authority: [
      { to: '/authority', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/authority/reports', label: 'Report queue', icon: ClipboardList },
      { to: '/reports', label: 'Public reports', icon: Compass },
      { to: '/authority/activity', label: 'Activity', icon: Activity },
      {
        to: '/onboarding/organization',
        label: 'Organization access',
        icon: Building2,
      },
      { to: '/authority/profile', label: 'Account profile', icon: User },
    ],
    admin: [
      { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/admin/users', label: 'Users', icon: Users },
      { to: '/admin/organizations', label: 'Organizations', icon: Building2 },
      { to: '/admin/reports', label: 'Reports', icon: FolderKanban },
      { to: '/admin/categories', label: 'Categories', icon: Tag },
    ],
  };

  const links = navConfig[activeRole] || navConfig.resident;

  const roleLabels = {
    resident: 'Resident Portal',
    authority: 'Authority Desk',
    admin: 'Platform Admin',
  };

  // Display user identity from backend-confirmed currentUser only.
  const displayUser = {
      name: currentUser?.name || currentUser?.email || '',
    sub: currentUser?.role === 'admin'
      ? 'Platform Governance Lead'
      : currentUser?.role === 'authority'
      ? 'Verified Authority Officer'
      : 'Resident',
    email: currentUser?.email || '',
  };

  const handleQuickSearch = (e) => {
    e.preventDefault();
    const q = quickSearch.trim();
    if (!q) return;
    navigate(`/reports?q=${encodeURIComponent(q)}`);
  };

  const renderSidebarContent = () => (
    <div className="h-full flex flex-col justify-between bg-white dark:bg-[#192630] border-r border-[#E2E8F0] dark:border-[#30414D]">
      <div>
        <div className="h-16 px-5 border-b border-[#E2E8F0] dark:border-[#30414D] flex items-center justify-between gap-2">
          <Link to="/" className="flex items-center gap-2.5 whitespace-nowrap">
            <span className="w-7 h-7 rounded bg-[#102A43] dark:bg-[#35B8A9] text-white dark:text-[#101820] flex items-center justify-center font-bold text-xs">
              CT
            </span>
            <span className="text-base font-bold tracking-tight text-[#102A43] dark:text-[#F2F6F8]">
              CivicTrace
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
            className="lg:hidden p-1.5 rounded text-[#64748B] dark:text-[#A6B4BF]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820]">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#A6B4BF] block">
            {roleLabels[activeRole]}
          </span>
          <span className="text-xs font-medium text-[#102A43] dark:text-[#F2F6F8] block truncate mt-0.5">
            {displayUser.sub}
          </span>
          <span className="text-[10px] text-[#64748B] dark:text-[#A6B4BF] block truncate mt-0.5">
            {displayUser.email}
          </span>
        </div>

        <nav aria-label={`${roleLabels[activeRole]} navigation`} className="p-3 space-y-1">
          {links.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3 py-2.5 rounded text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#102A43] text-white dark:bg-[#35B8A9] dark:text-[#101820]'
                      : 'text-[#263746] dark:text-[#A6B4BF] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] hover:text-[#102A43] dark:hover:text-[#F2F6F8]'
                  }`
                }
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge ? (
                  <span className="px-1.5 py-0.5 rounded bg-[#168C83] text-white dark:bg-[#101820] dark:text-[#35B8A9] text-[11px] font-semibold tabular-nums">
                    {item.badge}
                  </span>
                ) : null}
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div className="p-4 border-t border-[#E2E8F0] dark:border-[#30414D] space-y-3">
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#30414D]">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#102A43] dark:text-[#F2F6F8] truncate">
              {displayUser.name}
            </p>
            <Link
              to="/"
              className="text-[11px] text-[#168C83] dark:text-[#35B8A9] hover:underline"
            >
              Public portal
            </Link>
          </div>
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
            aria-label="Sign out"
            className="p-2 rounded text-[#64748B] dark:text-[#A6B4BF] hover:text-red-600 dark:hover:text-red-400 hover:bg-[#F5F7F8] dark:hover:bg-[#101820]"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F5F7F8] dark:bg-[#101820] text-[#102A43] dark:text-[#F2F6F8]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded focus:bg-[#168C83] focus:text-white dark:focus:bg-[#35B8A9] dark:focus:text-[#101820] focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to main content
      </a>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block fixed inset-y-0 left-0 w-64 z-30">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-[#102A43]/50 dark:bg-black/60"
            aria-hidden="true"
            onClick={() => setSidebarOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Workspace navigation"
            className="relative w-72 max-w-[85vw] h-full z-10"
          >
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="lg:pl-64 flex flex-col min-h-screen">
        <header className="sticky top-0 z-20 h-16 bg-white dark:bg-[#192630] border-b border-[#E2E8F0] dark:border-[#30414D] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open workspace navigation"
              className="lg:hidden p-2 rounded border border-[#E2E8F0] dark:border-[#30414D] text-[#102A43] dark:text-[#F2F6F8]"
            >
              <Menu className="w-5 h-5" />
            </button>

            <form onSubmit={handleQuickSearch} className="hidden sm:block relative flex-1 max-w-md">
              <Search
                className="w-4 h-4 text-[#64748B] dark:text-[#A6B4BF] absolute left-3 top-2.5"
                aria-hidden="true"
              />
              <input
                type="text"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Search reference ID (e.g. CT-2024-8821) or LGA..."
                aria-label="Search reports by reference ID or location"
                className="w-full pl-9 pr-3 py-1.5 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
              />
            </form>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {activeRole === 'resident' && (
              <Link
                to="/reports/new"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-xs sm:text-sm font-semibold whitespace-nowrap"
              >
                <PlusCircle className="w-4 h-4" aria-hidden="true" />
                <span>Report an issue</span>
              </Link>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="p-2 rounded border border-[#E2E8F0] dark:border-[#30414D] text-[#263746] dark:text-[#A6B4BF] hover:bg-[#F5F7F8] dark:hover:bg-[#101820]"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        <OfflineBanner />

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 px-4 sm:px-6 lg:px-8 py-6 sm:py-8 max-w-7xl w-full mx-auto space-y-6 focus:outline-none"
        >
          {(title || subtitle) && (
            <div className="pb-4 border-b border-[#E2E8F0] dark:border-[#30414D]">
              {title && (
                <h1 className="text-2xl font-semibold text-[#102A43] dark:text-[#F2F6F8] tracking-tight">
                  {title}
                </h1>
              )}
              {subtitle && (
                <p className="mt-1 text-sm text-[#64748B] dark:text-[#A6B4BF]">{subtitle}</p>
              )}
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
