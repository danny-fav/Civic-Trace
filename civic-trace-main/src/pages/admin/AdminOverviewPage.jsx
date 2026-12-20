import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  ClipboardList,
  ShieldAlert,
  Tag,
  Users,
} from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { AnalyticsPanel } from '../../components/AnalyticsPanel.jsx';
import { TriagePanel } from '../../components/TriagePanel.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { REPORT_STATUSES, STATUS_STYLES } from '../../utils/civicConstants.js';
import { adminStatsApi } from '../../services/civicService.js';

export function AdminOverviewPage() {
  const { accessToken } = useAppState();
  const [stats, setStats] = useState({
    totalUsers: 0,
    totalReports: 0,
    pendingOrgs: 0,
    approvedOrgs: 0,
    statusSummary: [],
    flagCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchStats = useCallback(async () => {
    if (!accessToken) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [
        totalUsers,
        totalReports,
        pendingOrgs,
        approvedOrgs,
        flagCount,
      ] = await Promise.all([
        adminStatsApi.getUserCount(accessToken),
        adminStatsApi.getReportCount(accessToken),
        adminStatsApi.getOrgCountByApprovalStatus('pending', accessToken),
        adminStatsApi.getOrgCountByApprovalStatus('approved', accessToken),
        adminStatsApi.getFlagCount(accessToken),
      ]);

      const statusResults = await Promise.all(
        REPORT_STATUSES.map((status) =>
          adminStatsApi
            .getReportCountByStatus(status, accessToken)
            .then((count) => ({ status, count }))
        )
      );

      setStats({
        totalUsers,
        totalReports,
        pendingOrgs,
        approvedOrgs,
        statusSummary: statusResults,
        flagCount,
      });
    } catch (err) {
      setError(err.message || 'Failed to load dashboard statistics.');
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  if (loading) {
    return (
      <DashboardLayout
        roleScope="admin"
        title="Platform administration"
        subtitle="Oversee user roles, authority verification, report moderation, and category governance."
      >
        <div className="flex h-full items-center justify-center text-[#64748B]">
          Loading platform metrics…
        </div>
      </DashboardLayout>
    );
  }

  const kpis = [
    {
      label: 'Total users',
      value: stats.totalUsers,
      note: 'Residents, officers, admins',
      icon: Users,
    },
    {
      label: 'Total reports',
      value: stats.totalReports,
      note: 'Across all states & categories',
      icon: ClipboardList,
    },
    {
      label: 'Pending authorities',
      value: stats.pendingOrgs,
      note: `${stats.approvedOrgs} approved agencies`,
      icon: Building2,
    },
    {
      label: 'Flagged reports',
      value: stats.flagCount,
      note: 'Queued for moderation review',
      icon: ShieldAlert,
    },
  ];

  return (
    <DashboardLayout
      roleScope="admin"
      title="Platform administration"
      subtitle="Oversee user roles, authority verification, report moderation, and category governance."
    >
      {error && (
        <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-4 mb-6">
          <p className="text-sm text-[#991B1B]">{error}</p>
        </div>
      )}
      {/* KPI Cards */}
      <section aria-label="Platform metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-2"
            >
              <div className="flex items-center justify-between text-xs font-medium text-[#64748B] dark:text-[#A6B4BF]">
                <span>{item.label}</span>
                <Icon className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9]" aria-hidden="true" />
              </div>
              <p className="text-3xl font-bold text-[#102A43] dark:text-[#F2F6F8] tabular-nums">
                {item.value}
              </p>
              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">{item.note}</p>
            </div>
          );
        })}
      </section>

      <section
        aria-label="Category management shortcut"
        className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3"
      >
        <p className="text-sm text-[#263746] dark:text-[#A6B4BF] inline-flex items-center gap-2">
          <Tag
            className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9]"
            aria-hidden="true"
          />
          <span>
            Need a new issue category? Add categories, set SLA windows, and
            manage lead agencies.
          </span>
        </p>
        <Link
          to="/admin/categories"
          className="text-xs font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline inline-flex items-center gap-1"
        >
          <span>Add or manage categories</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Pending Authority Approvals */}
        <section className="lg:col-span-7 bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Pending authority verification
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                Agencies requesting official triage access on CivicTrace
              </p>
            </div>
            <Link
              to="/admin/organizations"
              className="text-xs font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline inline-flex items-center gap-1"
            >
              <span>Manage organizations</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {stats.pendingOrgs === 0 ? (
            <p className="text-sm text-[#64748B] dark:text-[#A6B4BF] py-4">
              All submitted authority registrations have been reviewed.
            </p>
          ) : (
            <p className="text-sm text-[#64748B] dark:text-[#A6B4BF] py-4">
              {stats.pendingOrgs} authority registration(s) pending review.
              Open management to review applications.
            </p>
          )}
        </section>

        {/* Report Status Summary */}
        <section className="lg:col-span-5 bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
            Report status summary
          </h2>
          <div className="space-y-2.5">
            {stats.statusSummary.map((row) => {
              const pct =
                stats.totalReports > 0
                  ? Math.round((row.count / stats.totalReports) * 100)
                  : 0;
              return (
                <div key={row.status} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#263746] dark:text-[#A6B4BF] font-medium">
                      {row.status}
                    </span>
                    <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8] tabular-nums">
                      {row.count}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#F5F7F8] dark:bg-[#101820] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${STATUS_STYLES[row.status]?.bar || 'bg-slate-500'}`}
                      style={{ width: `${Math.max(pct, row.count > 0 ? 6 : 0)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <TriagePanel scope="admin" accessToken={accessToken} />

      <AnalyticsPanel scope="admin" accessToken={accessToken} />
    </DashboardLayout>
  );
}
