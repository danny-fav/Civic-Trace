import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';
import { Flag, Search } from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { EmptyState, ErrorBanner } from '../../components/StateFeedback.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import {
  adminReportsApi,
  reportsApi,
} from '../../services/civicService.js';
import {
  mapReportFromApi,
  mapReportFlagFromApi,
  normalizePagedResponse,
} from '../../utils/reportApiMapping.js';

/**
 * Valid admin status transitions by current status.
 * Platform admins may perform all transitions in REPORT_STATUS_TRANSITIONS
 * plus ADMIN_ONLY_TRANSITIONS (reopening Resolved/Rejected to Under Review).
 * Reason is required for "Needs Information" and "Rejected".
 */
const ADMIN_TRANSITIONS = {
  Submitted: ['Under Review', 'Needs Information', 'Rejected'],
  'Under Review': ['Accepted', 'Needs Information', 'Rejected'],
  Accepted: ['In Progress'],
  'In Progress': ['Resolved'],
  'Needs Information': ['Under Review', 'Rejected'],
  Resolved: ['Under Review'],
  Rejected: ['Under Review'],
};

const REASON_REQUIRED_STATUSES = new Set(['Needs Information', 'Rejected']);

export function AdminReportsPage() {
  const { accessToken } = useAppState();

  // --- Reports state ---
  const [reportsPage, setReportsPage] = useState({
    results: [],
    count: 0,
    page: 1,
    total_pages: 0,
    page_size: 20,
  });
  const [reportsLoading, setReportsLoading] = useState(true);
  const [reportsError, setReportsError] = useState(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // --- Flags state ---
  const [flagsPage, setFlagsPage] = useState({
    results: [],
    count: 0,
    page: 1,
    total_pages: 0,
    page_size: 20,
  });
  const [flagsLoading, setFlagsLoading] = useState(true);
  const [flagsError, setFlagsError] = useState(null);

  // --- Per-report status update state ---
  const [updatingReportId, setUpdatingReportId] = useState(null);
  const [pendingStatus, setPendingStatus] = useState('');
  const [pendingReason, setPendingReason] = useState('');

  const fetchReports = useCallback(async () => {
    if (!accessToken) {
      setReportsLoading(false);
      setReportsError(null);
      setReportsPage({
        results: [],
        count: 0,
        page: 1,
        total_pages: 0,
        page_size: 20,
      });
      return;
    }
    setReportsLoading(true);
    setReportsError(null);
    try {
      const params = {
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(statusFilter ? { status: statusFilter } : {}),
        page: reportsPage.page,
      };
      const data = await adminReportsApi.list(params, accessToken);
      setReportsPage(normalizePagedResponse(data, reportsPage.page));
    } catch (err) {
      setReportsError(err.message || 'Unable to load reports.');
      setReportsPage({
        results: [],
        count: 0,
        page: 1,
        total_pages: 0,
        page_size: 20,
      });
    } finally {
      setReportsLoading(false);
    }
  }, [accessToken, search, statusFilter, reportsPage.page]);

  const fetchFlags = useCallback(async () => {
    if (!accessToken) {
      setFlagsLoading(false);
      setFlagsError(null);
      setFlagsPage({
        results: [],
        count: 0,
        page: 1,
        total_pages: 0,
        page_size: 20,
      });
      return;
    }
    setFlagsLoading(true);
    setFlagsError(null);
    try {
      const data = await adminReportsApi.flags(accessToken, flagsPage.page);
      setFlagsPage(normalizePagedResponse(data, flagsPage.page));
    } catch (err) {
      setFlagsError(err.message || 'Unable to load flags.');
      setFlagsPage({
        results: [],
        count: 0,
        page: 1,
        total_pages: 0,
        page_size: 20,
      });
    } finally {
      setFlagsLoading(false);
    }
  }, [accessToken, flagsPage.page]);

  useEffect(() => {
    setReportsPage((prev) => ({ ...prev, page: 1 }));
  }, [accessToken, search, statusFilter]);

  useEffect(() => {
    setFlagsPage((prev) => ({ ...prev, page: 1 }));
  }, [accessToken]);

  useEffect(() => {
    fetchReports();
    fetchFlags();
  }, [fetchReports, fetchFlags]);

  const reports = reportsPage.results;
  const flags = flagsPage.results;

  // --- Status update handler ---
  const [updateError, setUpdateError] = useState(null);

  const handleStatusChange = (reportId, newStatus) => {
    setPendingStatus(newStatus);
    setPendingReason('');
    setUpdateError(null);
    setUpdatingReportId(reportId);
  };

  const handleStatusSubmit = async (e) => {
    e.preventDefault();
    const reportId = updatingReportId;
    const newStatus = pendingStatus;
    const reason = pendingReason.trim();

    if (!reportId || !newStatus) return;

    const isReasonRequired = REASON_REQUIRED_STATUSES.has(newStatus);
    if (isReasonRequired && !reason) {
      setUpdateError('A reason is required for this status change.');
      return;
    }

    try {
      await adminReportsApi.updateStatus(
        reportId,
        { new_status: newStatus, ...(reason ? { reason } : {}) },
        accessToken
      );
      // Refresh the affected report in the current page.
      setReportsPage((prev) => ({
        ...prev,
        results: prev.results.map((r) =>
          r.id === reportId ? { ...r, status: newStatus } : r
        ),
      }));
      setUpdatingReportId(null);
      setPendingStatus('');
      setPendingReason('');
      setUpdateError(null);
    } catch (err) {
      if (err.status === 403) {
        setUpdateError('You are not authorized to update this report.');
      } else if (err.status === 404) {
        setUpdateError('This report could not be found.');
      } else if (err.status === 409) {
        setUpdateError(
          'This report was updated by another moderator. Please refresh.'
        );
      } else if (err.status === 400 && err.data) {
        setUpdateError(
          err.data.reason ||
          err.data.new_status ||
          'Validation failed. Please check your entries.'
        );
      } else {
        setUpdateError(err.message || 'Unable to update report status.');
      }
    }
  };

  const handleCancelUpdate = () => {
    setUpdatingReportId(null);
    setPendingStatus('');
    setPendingReason('');
    setUpdateError(null);
  };

  const goToReportsPage = (next) =>
    setReportsPage((prev) => ({
      ...prev,
      page: Math.max(1, Math.min(next, prev.total_pages || 1)),
    }));

  const goToFlagsPage = (next) =>
    setFlagsPage((prev) => ({
      ...prev,
      page: Math.max(1, Math.min(next, prev.total_pages || 1)),
    }));

  const validTransitions = useMemo(() => {
    const byStatus = {};
    for (const [current, nexts] of Object.entries(ADMIN_TRANSITIONS)) {
      byStatus[current] = nexts;
    }
    return byStatus;
  }, []);

  return (
    <DashboardLayout
      roleScope="admin"
      title="Report moderation"
      subtitle="Review platform reports, moderate flags, and manage report status and assignment."
    >
      {/* Reports section */}
      <section className="mb-8 space-y-4">
        <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search
                className="w-4 h-4 text-[#64748B] dark:text-[#A6B4BF] absolute left-3 top-2.5"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by reference ID, title, or location..."
                aria-label="Search reports"
                className="w-full pl-9 pr-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter reports by status"
              className="px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
            >
              <option value="">All statuses</option>
              <option value="Submitted">Submitted</option>
              <option value="Under Review">Under Review</option>
              <option value="Accepted">Accepted</option>
              <option value="In Progress">In Progress</option>
              <option value="Needs Information">Needs Information</option>
              <option value="Resolved">Resolved</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>

          {reportsLoading ? (
            <div className="h-48 flex items-center justify-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#168C83] dark:border-[#35B8A9]" />
            </div>
          ) : reportsError ? (
            <ErrorBanner
              title="Unable to load reports"
              message={reportsError}
              onRetry={fetchReports}
            />
          ) : reports.length === 0 ? (
            <EmptyState
              title="No reports match filters"
              description={
                search || statusFilter
                  ? 'Clear the search or status filter to view all reports.'
                  : 'There are no reports on the platform.'
              }
              actionLabel="Clear filters"
              onAction={() => {
                setSearch('');
                setStatusFilter('');
              }}
            />
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-[#30414D]">
              {reports.map((report) => {
                const transitions = validTransitions[report.status] || [];
                const isUpdating = updatingReportId === report.id;
                return (
                  <article
                    key={report.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                          {report.reference}
                        </span>
                        <StatusBadge status={report.status} />
                        <span className="text-[#64748B] dark:text-[#A6B4BF]">
                          {report.category}
                        </span>
                      </div>
                      <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                        <Link
                          to={`/reports/${report.id}`}
                          className="hover:text-[#168C83] dark:hover:text-[#35B8A9]"
                        >
                          {report.title}
                        </Link>
                      </h2>
                      <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                        {report.location} ({report.lga}, {report.state}) ·{' '}
                        {report.reporterDisplay}
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                        {new Date(report.createdAt).toLocaleDateString(undefined, {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </p>
                    </div>

                    <div className="flex flex-col lg:flex-row items-center gap-3 shrink-0">
                      {report.status === 'Submitted' && (
                        <Link
                          to={`/reports/${report.id}/edit`}
                          className="px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-xs font-semibold text-[#102A43] dark:text-[#F2F6F8] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] whitespace-nowrap"
                        >
                          Edit
                        </Link>
                      )}
                      {transitions.length > 0 && (
                        <form onSubmit={handleStatusSubmit} className="space-y-2">
                          <select
                            value={pendingStatus || ''}
                            onChange={(e) =>
                              handleStatusChange(report.id, e.target.value)
                            }
                            disabled={isUpdating || updatingReportId !== null}
                            className="px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-xs font-medium text-[#102A43] dark:text-[#F2F6F8]"
                          >
                            <option value="">Change status</option>
                            {transitions.map((next) => (
                              <option key={next} value={next}>
                                {next}
                              </option>
                            ))}
                          </select>
                          {pendingStatus &&
                            REASON_REQUIRED_STATUSES.has(pendingStatus) && (
                              <input
                                type="text"
                                value={pendingReason}
                                onChange={(e) => setPendingReason(e.target.value)}
                                placeholder="Reason (required)"
                                disabled={isUpdating}
                                className="px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-xs text-[#102A43] dark:text-[#F2F6F8]"
                              />
                            )}
                          <button
                            type="submit"
                            disabled={
                              !pendingStatus ||
                              (REASON_REQUIRED_STATUSES.has(pendingStatus) &&
                                !pendingReason.trim()) ||
                              isUpdating
                            }
                            className={`px-3 py-1.5 rounded text-xs font-semibold text-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                              isUpdating
                                ? 'bg-[#94A3B8]'
                                : 'bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820]'
                            }`}
                          >
                            {isUpdating ? 'Updating…' : 'Update'}
                          </button>
                          <button
                            type="button"
                            onClick={handleCancelUpdate}
                            disabled={isUpdating}
                            className="px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-xs font-medium text-[#263746] dark:text-[#A6B4BF] disabled:opacity-60"
                          >
                            Cancel
                          </button>
                          {updateError && (
                            <p className="text-xs text-red-600 dark:text-red-400">
                              {updateError}
                            </p>
                          )}
                        </form>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {reportsPage.total_pages > 1 && (
            <div className="pt-4 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => goToReportsPage(reportsPage.page - 1)}
                disabled={reportsPage.page <= 1}
                className="px-4 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#192630] text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Previous
              </button>
              <span className="text-xs text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
                Page {reportsPage.page} of {reportsPage.total_pages}
              </span>
              <button
                type="button"
                onClick={() => goToReportsPage(reportsPage.page + 1)}
                disabled={reportsPage.page >= reportsPage.total_pages}
                className="px-4 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#192630] text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Next
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Flags section */}
      <section className="space-y-4">
        <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Flagged reports
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                Reports flagged by residents for moderation review.
              </p>
            </div>
          </div>

          {flagsLoading ? (
            <div className="h-48 flex items-center justify-center">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#168C83] dark:border-[#35B8A9]" />
            </div>
          ) : flagsError ? (
            <ErrorBanner
              title="Unable to load flags"
              message={flagsError}
              onRetry={fetchFlags}
            />
          ) : flags.length === 0 ? (
            <EmptyState
              title="No flagged reports"
              description="No reports have been flagged for moderation."
            />
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-[#30414D]">
              {flags.map((flag) => (
                <article
                  key={flag.id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                        {flag.reference}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800 font-semibold uppercase">
                        Flagged
                      </span>
                    </div>
                    <p className="text-sm text-[#263746] dark:text-[#F2F6F8]">
                      {flag.reason}
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                      {new Date(flag.createdAt).toLocaleDateString(undefined, {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </p>
                  </div>
                  <div className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                    Reference: {flag.reference}
                  </div>
                </article>
              ))}
            </div>
          )}

          {flagsPage.total_pages > 1 && (
            <div className="pt-4 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => goToFlagsPage(flagsPage.page - 1)}
                disabled={flagsPage.page <= 1}
                className="px-4 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#192630] text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Previous
              </button>
              <span className="text-xs text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
                Page {flagsPage.page} of {flagsPage.total_pages}
              </span>
              <button
                type="button"
                onClick={() => goToFlagsPage(flagsPage.page + 1)}
                disabled={flagsPage.page >= flagsPage.total_pages}
                className="px-4 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#192630] text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Next
              </button>
            </div>
          )}
        </div>
      </section>
    </DashboardLayout>
  );
}


