import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardList,
  Clock,
  Wrench,
} from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { AnalyticsPanel } from '../../components/AnalyticsPanel.jsx';
import { TriagePanel } from '../../components/TriagePanel.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../../components/StateFeedback.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { authorityReportsApi } from '../../services/civicService.js';
import { mapReportFromApi } from '../../utils/reportApiMapping.js';
import { computeAuthorityStats } from '../../utils/reportLogic.js';
import { STATUS_STYLES } from '../../utils/civicConstants.js';

const ACTIVE_STATUSES = ['Submitted', 'Under Review', 'Needs Information', 'Accepted', 'In Progress'];

// Priority ranking for the triage queue (highest first). Mirrors the backend
// Report.priority choices: Critical, High, Normal, Low.
const PRIORITY_RANK = { Critical: 4, High: 3, Normal: 2, Low: 1 };

export function AuthorityOverviewPage() {
  const { accessToken } = useAppState();

  const [allReports, setAllReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Invalidates in-flight requests when a newer fetch starts or the page unmounts.
  const requestIdRef = useRef(0);

  const fetchAllReports = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);

    try {
      const firstPage = await authorityReportsApi.list(1, accessToken);
      if (requestId !== requestIdRef.current) return;

      const totalPages =
        Number.isInteger(firstPage.total_pages) && firstPage.total_pages > 0
          ? firstPage.total_pages
          : 1;
      const allResults = Array.isArray(firstPage.results) ? [...firstPage.results] : [];

      if (totalPages > 1) {
        const remaining = await Promise.all(
          Array.from({ length: totalPages - 1 }, (_, i) =>
            authorityReportsApi.list(i + 2, accessToken),
          ),
        );
        if (requestId !== requestIdRef.current) return;
        for (const pageData of remaining) {
          if (Array.isArray(pageData.results)) {
            allResults.push(...pageData.results);
          }
        }
      }

      if (requestId !== requestIdRef.current) return;

      // The backend returns reports newest-first (-created_at). Concatenation
      // preserves page order, so the first entries are the most recent.
      setAllReports(allResults.map(mapReportFromApi));
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      setError(err.message || 'Failed to load authority reports.');
      setAllReports([]);
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [accessToken]);

  useEffect(() => {
    fetchAllReports();
    return () => {
      // Invalidate any in-flight request on unmount / dependency change.
      requestIdRef.current += 1;
    };
  }, [fetchAllReports]);

  if (loading) {
    return (
      <DashboardLayout roleScope="authority">
        <LoadingSkeleton rows={4} />
      </DashboardLayout>
    );
  }

  if (error) {
    return (
      <DashboardLayout roleScope="authority">
        <ErrorBanner
          title="Unable to load authority overview"
          message={error}
          onRetry={fetchAllReports}
        />
      </DashboardLayout>
    );
  }

  if (allReports.length === 0) {
    return (
      <DashboardLayout roleScope="authority" title="Authority workspace">
        <EmptyState
          title="No assigned reports"
          description="Reports assigned to your organization will appear here once an administrator assigns them to your agency."
        />
      </DashboardLayout>
    );
  }

  const stats = computeAuthorityStats(allReports);
  // filter() returns a new array, so sorting it does not mutate allReports.
  const urgentQueue = allReports
    .filter((r) => ACTIVE_STATUSES.includes(r.status))
    .sort((a, b) => {
      const rankDiff = (PRIORITY_RANK[b.priority] ?? 0) - (PRIORITY_RANK[a.priority] ?? 0);
      if (rankDiff !== 0) return rankDiff;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    })
    .slice(0, 4);

  const statCards = [
    {
      label: 'Assigned reports',
      value: stats.totalAssigned,
      note: 'All pipeline records',
      icon: ClipboardList,
    },
    {
      label: 'Awaiting review',
      value: stats.awaitingReview,
      note: 'Submitted, review, or info needed',
      icon: Clock,
    },
    {
      label: 'In progress',
      value: stats.inProgress,
      note: 'Accepted or crews deployed',
      icon: Wrench,
    },
    {
      label: 'Resolved',
      value: stats.resolved,
      note: 'Closed with photo proof',
      icon: CheckCircle2,
    },
  ];

  return (
    <DashboardLayout roleScope="authority">
      {/* Workspace header */}
      <section className="bg-[#102A43] dark:bg-[#192630] border border-[#102A43] dark:border-[#30414D] rounded-lg p-6 text-white flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#35B8A9]">
            <Building2 className="w-4 h-4" aria-hidden="true" />
            <span>Authority workspace</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Report triage &amp; status management
          </h1>
          <p className="text-sm text-slate-300 max-w-2xl">
            Review reports assigned to your organization, track their status, and record progress.
          </p>
        </div>

        <div className="bg-white/10 dark:bg-[#101820] border border-white/15 dark:border-[#30414D] rounded-lg px-5 py-4 shrink-0">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-slate-300">Total assigned</p>
            <p className="text-2xl font-bold text-[#35B8A9] tabular-nums">{stats.totalAssigned}</p>
          </div>
        </div>
      </section>

      {/* KPI Cards */}
      <section aria-label="Authority pipeline metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((item) => {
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 cols: Priority Queue Preview */}
        <section className="lg:col-span-7 bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Active triage queue
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                Open a record to inspect evidence and update its status
              </p>
            </div>
            <Link
              to="/authority/reports"
              className="text-xs font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline inline-flex items-center gap-1"
            >
              <span>Full queue</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {urgentQueue.length === 0 ? (
            <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
              No active reports in the pipeline.
            </p>
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-[#30414D]">
              {urgentQueue.map((report) => (
                <div
                  key={report.id}
                  className="py-4 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                        {report.reference}
                      </span>
                      <StatusBadge status={report.status} />
                      <span className="text-[#64748B] dark:text-[#A6B4BF]">
                        {report.priority} priority
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] truncate">
                      {report.title}
                    </h3>
                    <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                      {report.lga}, {report.state} · {report.supporters} supporters
                    </p>
                  </div>

                  <Link
                    to={`/authority/reports/${report.id}`}
                    className="px-3.5 py-2 rounded bg-[#102A43] hover:bg-[#1b3c5e] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-xs font-semibold whitespace-nowrap self-start sm:self-center"
                  >
                    Manage ticket
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Right 5 cols: Status Distribution */}
        <section className="lg:col-span-5 bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
            Report distribution by status
          </h2>
          <div className="space-y-3">
            {stats.byStatus.map((row) => {
              const pct =
                stats.totalAssigned > 0
                  ? Math.round((row.count / stats.totalAssigned) * 100)
                  : 0;
              const barClass = STATUS_STYLES[row.status]?.bar || 'bg-slate-500';
              return (
                <div key={row.status} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#263746] dark:text-[#A6B4BF]">
                      {row.status}
                    </span>
                    <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8] tabular-nums">
                      {row.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#F5F7F8] dark:bg-[#101820] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${barClass}`}
                      style={{ width: `${Math.max(pct, row.count > 0 ? 6 : 0)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <TriagePanel scope="authority" accessToken={accessToken} />

      <AnalyticsPanel scope="authority" accessToken={accessToken} />
    </DashboardLayout>
  );
}