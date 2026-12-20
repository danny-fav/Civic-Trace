import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Flag,
  History,
  Search,
  ShieldCheck,
  ShieldX,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { AiSuggestionsPanel } from '../../components/AiSuggestionsPanel.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { EmptyState, ErrorBanner } from '../../components/StateFeedback.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import {
  adminReportsApi,
  organizationsApi,
} from '../../services/civicService.js';
import {
  mapModerationEventFromApi,
  mapReportFlagFromApi,
  mapReportFromApi,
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

const FLAG_STATUS_FILTERS = [
  { id: 'pending', label: 'Pending' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'dismissed', label: 'Dismissed' },
  { id: 'all', label: 'All' },
];

const FLAG_REASON_LABELS = {
  inappropriate: 'Inappropriate',
  spam: 'Spam',
  misleading: 'Misleading',
  abusive: 'Abusive',
  duplicate: 'Duplicate',
};

const FLAG_STATUS_STYLES = {
  pending:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
  resolved:
    'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800',
  dismissed:
    'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600',
};

const MODERATION_ACTION_LABELS = {
  flag_resolved: 'Flag resolved',
  flag_dismissed: 'Flag dismissed',
  report_hidden: 'Report hidden',
  report_restored: 'Report restored',
};

const MODERATION_ACTION_STYLES = {
  flag_resolved: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800',
  flag_dismissed: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600',
  report_hidden: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
  report_restored: 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-200 dark:border-teal-800',
};

function formatDate(value, withTime = false) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

function extractErrorMessage(err, fallback) {
  if (err.status === 403) return 'You are not authorized to perform this action.';
  if (err.status === 404) return 'The item could not be found.';
  if (err.status === 409) return 'This item was already updated. Please refresh.';
  if (err.status === 400 && err.data) {
    const messages = Object.values(err.data).flat();
    if (messages.length > 0) return messages.join(' ');
  }
  return err.message || fallback;
}

function FlagModerationCard({ flag, onDecide, onSetVisibility }) {
  const [note, setNote] = useState('');
  const [hideReport, setHideReport] = useState(false);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const isPending = flag.status === 'pending';

  const handleDecision = async (status) => {
    setError(null);
    setBusy(status === 'resolved' ? 'resolve' : 'dismiss');
    try {
      await onDecide(flag, {
        status,
        note: note.trim(),
        ...(status === 'resolved' && hideReport ? { hide_report: true } : {}),
      });
      setNote('');
      setHideReport(false);
    } catch (err) {
      setError(err.message || 'Unable to update flag.');
    } finally {
      setBusy(null);
    }
  };

  const handleVisibility = async () => {
    setError(null);
    setBusy('visibility');
    try {
      await onSetVisibility(flag, !flag.reportIsHidden);
    } catch (err) {
      setError(err.message || 'Unable to update report visibility.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <article className="p-4 space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {flag.reportId ? (
              <Link
                to={`/reports/${flag.reportId}`}
                className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8] hover:text-[#168C83] dark:hover:text-[#35B8A9]"
              >
                {flag.reference}
              </Link>
            ) : (
              <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                {flag.reference}
              </span>
            )}
            <span
              className={`px-2 py-0.5 rounded border text-[11px] font-semibold uppercase ${
                FLAG_STATUS_STYLES[flag.status] || FLAG_STATUS_STYLES.pending
              }`}
            >
              {flag.status}
            </span>
            {flag.reportIsHidden && (
              <span className="px-2 py-0.5 rounded border text-[11px] font-semibold uppercase bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800">
                Hidden
              </span>
            )}
          </div>

          {flag.reportTitle && (
            <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] break-words">
              {flag.reportId ? (
                <Link
                  to={`/reports/${flag.reportId}`}
                  className="hover:text-[#168C83] dark:hover:text-[#35B8A9]"
                >
                  {flag.reportTitle}
                </Link>
              ) : (
                flag.reportTitle
              )}
            </h3>
          )}

          <p className="text-sm text-[#263746] dark:text-[#F2F6F8]">
            Reason:{' '}
            <span className="font-medium">
              {FLAG_REASON_LABELS[flag.reason] || flag.reason}
            </span>
          </p>
          <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
            Flagged {formatDate(flag.createdAt, true)}
          </p>

          {!isPending && (
            <div className="text-xs text-[#64748B] dark:text-[#A6B4BF] space-y-0.5 pt-1">
              <p>
                {flag.status === 'resolved' ? 'Resolved' : 'Dismissed'}
                {flag.resolvedByLabel ? ` by ${flag.resolvedByLabel}` : ''}
                {flag.resolvedAt ? ` · ${formatDate(flag.resolvedAt, true)}` : ''}
              </p>
              {flag.resolutionNote && (
                <p className="text-[#263746] dark:text-[#F2F6F8]">
                  Note: {flag.resolutionNote}
                </p>
              )}
            </div>
          )}
        </div>

        {!isPending && flag.reportId && (
          <button
            type="button"
            onClick={handleVisibility}
            disabled={Boolean(busy)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-xs font-semibold text-[#102A43] dark:text-[#F2F6F8] hover:border-[#168C83] dark:hover:border-[#35B8A9] disabled:opacity-50 disabled:cursor-not-allowed self-start shrink-0"
          >
            {flag.reportIsHidden ? (
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>
              {busy === 'visibility'
                ? 'Updating…'
                : flag.reportIsHidden
                  ? 'Restore report'
                  : 'Hide report'}
            </span>
          </button>
        )}
      </div>

      {isPending && flag.reportId && (
        <div className="space-y-2.5 pt-1 border-t border-[#E2E8F0] dark:border-[#30414D]">
          <label
            htmlFor={`flag-note-${flag.id}`}
            className="block text-xs font-medium text-[#102A43] dark:text-[#F2F6F8] pt-2"
          >
            Moderation note (optional)
          </label>
          <input
            id={`flag-note-${flag.id}`}
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add context for the audit trail..."
            maxLength={255}
            disabled={Boolean(busy)}
            className="w-full px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-xs text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50"
          />
          <label className="inline-flex items-center gap-2 text-xs text-[#263746] dark:text-[#A6B4BF]">
            <input
              type="checkbox"
              checked={hideReport}
              onChange={(e) => setHideReport(e.target.checked)}
              disabled={Boolean(busy)}
              className="rounded border-[#CBD5E1] dark:border-[#30414D]"
            />
            <span>Hide report from public and authority feeds when resolving</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleDecision('resolved')}
              disabled={Boolean(busy)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{busy === 'resolve' ? 'Resolving…' : 'Resolve'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleDecision('dismissed')}
              disabled={Boolean(busy)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-xs font-semibold text-[#263746] dark:text-[#A6B4BF] hover:border-[#102A43] dark:hover:border-[#A6B4BF] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <ShieldX className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{busy === 'dismiss' ? 'Dismissing…' : 'Dismiss'}</span>
            </button>
          </div>
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="text-xs text-red-700 dark:text-red-300 flex items-start gap-1"
        >
          <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </article>
  );
}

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

  // --- Organizations (assignment options) ---
  const [organizations, setOrganizations] = useState([]);
  const [orgsLoading, setOrgsLoading] = useState(true);
  const [orgsError, setOrgsError] = useState(null);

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
  const [flagStatusFilter, setFlagStatusFilter] = useState('pending');

  // --- Moderation audit trail state ---
  const [historyPage, setHistoryPage] = useState({
    results: [],
    count: 0,
    page: 1,
    total_pages: 0,
    page_size: 20,
  });
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState(null);

  // --- Per-report status update state ---
  const [updatingReportId, setUpdatingReportId] = useState(null);
  const [pendingStatus, setPendingStatus] = useState('');
  const [pendingReason, setPendingReason] = useState('');
  const [updateError, setUpdateError] = useState(null);

  // --- Per-report assignment state ---
  const [assigningReportId, setAssigningReportId] = useState(null);
  const [pendingOrgId, setPendingOrgId] = useState('');
  const [assignmentError, setAssignmentError] = useState(null);
  const [assignmentSaving, setAssignmentSaving] = useState(false);
  const [aiPanelReportId, setAiPanelReportId] = useState(null);

  const handleAiReportUpdated = useCallback((reportId, updated) => {
    if (!updated || reportId == null) return;
    setReportsPage((prev) => ({
      ...prev,
      results: prev.results.map((item) =>
        item.id === reportId
          ? {
              ...item,
              ...(updated.priority ? { priority: updated.priority } : {}),
              ...(updated.category_name
                ? { category: updated.category_name }
                : {}),
              ...(updated.category_slug
                ? { categorySlug: updated.category_slug }
                : {}),
            }
          : item
      ),
    }));
  }, []);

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
        include_hidden: 1,
        page: reportsPage.page,
      };
      const data = await adminReportsApi.list(params, accessToken);
      const normalized = normalizePagedResponse(data, reportsPage.page);
      setReportsPage({
        ...normalized,
        results: normalized.results.map(mapReportFromApi),
      });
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
      const statusParam =
        flagStatusFilter === 'all' ? '' : flagStatusFilter;
      const data = await adminReportsApi.flags(
        accessToken,
        flagsPage.page,
        statusParam
      );
      const normalized = normalizePagedResponse(data, flagsPage.page);
      setFlagsPage({
        ...normalized,
        results: normalized.results.map(mapReportFlagFromApi),
      });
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
  }, [accessToken, flagsPage.page, flagStatusFilter]);

  const fetchHistory = useCallback(async () => {
    if (!accessToken) {
      setHistoryLoading(false);
      setHistoryError(null);
      setHistoryPage({
        results: [],
        count: 0,
        page: 1,
        total_pages: 0,
        page_size: 20,
      });
      return;
    }
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const data = await adminReportsApi.moderationHistory(
        { page: historyPage.page },
        accessToken
      );
      const normalized = normalizePagedResponse(data, historyPage.page);
      setHistoryPage({
        ...normalized,
        results: normalized.results.map(mapModerationEventFromApi),
      });
    } catch (err) {
      setHistoryError(err.message || 'Unable to load moderation history.');
      setHistoryPage({
        results: [],
        count: 0,
        page: 1,
        total_pages: 0,
        page_size: 20,
      });
    } finally {
      setHistoryLoading(false);
    }
  }, [accessToken, historyPage.page]);

  const fetchOrganizations = useCallback(async () => {
    if (!accessToken) {
      setOrganizations([]);
      setOrgsLoading(false);
      setOrgsError(null);
      return;
    }
    setOrgsLoading(true);
    setOrgsError(null);
    try {
      const data = await organizationsApi.list(
        { page_size: 100, ordering: 'name' },
        accessToken
      );
      const results = Array.isArray(data?.results) ? data.results : [];
      setOrganizations(
        results.map((org) => ({
          id: org.id,
          name: org.name,
          approvalStatus: org.approval_status || 'approved',
        }))
      );
    } catch (err) {
      setOrgsError(err.message || 'Unable to load organizations.');
      setOrganizations([]);
    } finally {
      setOrgsLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    setReportsPage((prev) =>
      prev.page === 1 ? prev : { ...prev, page: 1 }
    );
  }, [accessToken, search, statusFilter]);

  useEffect(() => {
    setFlagsPage((prev) => (prev.page === 1 ? prev : { ...prev, page: 1 }));
  }, [accessToken, flagStatusFilter]);

  useEffect(() => {
    setHistoryPage((prev) => (prev.page === 1 ? prev : { ...prev, page: 1 }));
  }, [accessToken]);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  useEffect(() => {
    fetchFlags();
  }, [fetchFlags]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  useEffect(() => {
    fetchOrganizations();
  }, [fetchOrganizations]);

  const reports = reportsPage.results;
  const flags = flagsPage.results;
  const history = historyPage.results;

  // --- Status update handlers ---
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

  // --- Assignment handlers ---
  const handleAssignmentSelect = (reportId, orgValue) => {
    setAssigningReportId(reportId);
    setPendingOrgId(orgValue);
    setAssignmentError(null);
  };

  const cancelAssignment = () => {
    setAssigningReportId(null);
    setPendingOrgId('');
    setAssignmentError(null);
  };

  const handleAssignmentSubmit = async (e, report) => {
    e.preventDefault();
    if (assigningReportId !== report.id) return;
    const organizationId = pendingOrgId === '' ? null : Number(pendingOrgId);
    setAssignmentSaving(true);
    setAssignmentError(null);
    try {
      const updated = await adminReportsApi.assign(
        report.id,
        Number.isFinite(organizationId) ? organizationId : null,
        accessToken
      );
      const selectedOrg =
        organizationId == null
          ? null
          : organizations.find((org) => org.id === organizationId) || null;
      setReportsPage((prev) => ({
        ...prev,
        results: prev.results.map((row) =>
          row.id === report.id
            ? {
                ...row,
                assignedAgencyId:
                  updated?.assigned_agency_id ?? organizationId ?? null,
                assignedAgencyName:
                  updated?.assigned_agency_name ?? selectedOrg?.name ?? null,
              }
            : row
        ),
      }));
      setAssigningReportId(null);
      setPendingOrgId('');
    } catch (err) {
      setAssignmentError(
        extractErrorMessage(err, 'Unable to update report assignment.')
      );
    } finally {
      setAssignmentSaving(false);
    }
  };

  // --- Flag moderation handlers ---
  const handleDecideFlag = async (flag, decision) => {
    try {
      await adminReportsApi.decideFlag(flag.id, decision, accessToken);
      await Promise.all([fetchFlags(), fetchReports(), fetchHistory()]);
    } catch (err) {
      throw new Error(extractErrorMessage(err, 'Unable to update flag.'));
    }
  };

  const handleSetVisibility = async (flag, hide) => {
    try {
      await adminReportsApi.setVisibility(
        flag.reportId,
        {
          is_hidden: hide,
          note: hide
            ? 'Hidden during flag moderation.'
            : 'Restored during flag moderation.',
        },
        accessToken
      );
      await Promise.all([fetchFlags(), fetchReports(), fetchHistory()]);
    } catch (err) {
      throw new Error(
        extractErrorMessage(err, 'Unable to update report visibility.')
      );
    }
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

  const goToHistoryPage = (next) =>
    setHistoryPage((prev) => ({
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

          {orgsError && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              Organization list unavailable ({orgsError}). Assignment changes are
              disabled until it loads.
            </p>
          )}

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
                const isAssigning = assigningReportId === report.id;
                const selectValue = isAssigning
                  ? pendingOrgId
                  : report.assignedAgencyId != null
                    ? String(report.assignedAgencyId)
                    : '';
                return (
                  <article
                    key={report.id}
                    className="p-4 space-y-4"
                  >
                    <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                          {report.reference}
                        </span>
                        <StatusBadge status={report.status} />
                        {report.isHidden && (
                          <span className="px-2 py-0.5 rounded border text-[11px] font-semibold uppercase bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800">
                            Hidden
                          </span>
                        )}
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
                      <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] flex items-center gap-1">
                        <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {report.assignedAgencyName
                            ? `Assigned to ${report.assignedAgencyName}`
                            : 'Unassigned'}
                        </span>
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                        {formatDate(report.createdAt)}
                      </p>
                    </div>

                    <div className="flex flex-col lg:flex-row xl:items-center gap-3 shrink-0">
                      <form
                        onSubmit={(e) => handleAssignmentSubmit(e, report)}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <label
                          htmlFor={`assign-org-${report.id}`}
                          className="sr-only"
                        >
                          Assign {report.reference} to organization
                        </label>
                        <select
                          id={`assign-org-${report.id}`}
                          value={selectValue}
                          onChange={(e) =>
                            handleAssignmentSelect(report.id, e.target.value)
                          }
                          disabled={orgsLoading || assignmentSaving}
                          className="px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-xs font-medium text-[#102A43] dark:text-[#F2F6F8] max-w-[190px] disabled:opacity-50"
                        >
                          <option value="">
                            {orgsLoading ? 'Loading organizations…' : 'Unassigned'}
                          </option>
                          {organizations.map((org) => (
                            <option key={org.id} value={org.id}>
                              {org.name}
                              {org.approvalStatus !== 'approved'
                                ? ` (${org.approvalStatus})`
                                : ''}
                            </option>
                          ))}
                        </select>
                        {isAssigning && (
                          <>
                            <button
                              type="submit"
                              disabled={assignmentSaving || orgsError !== null}
                              className="px-2.5 py-1.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-xs font-semibold text-white disabled:opacity-60 disabled:cursor-not-allowed"
                            >
                              {assignmentSaving ? 'Saving…' : 'Assign'}
                            </button>
                            <button
                              type="button"
                              onClick={cancelAssignment}
                              disabled={assignmentSaving}
                              className="px-2.5 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-xs font-medium text-[#263746] dark:text-[#A6B4BF] disabled:opacity-60"
                            >
                              Cancel
                            </button>
                          </>
                        )}
                      </form>

                      {report.status === 'Submitted' && (
                        <Link
                          to={`/reports/${report.id}/edit`}
                          className="px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-xs font-semibold text-[#102A43] dark:text-[#F2F6F8] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] whitespace-nowrap text-center"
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
                      {isAssigning && assignmentError && (
                        <p className="text-xs text-red-600 dark:text-red-400">
                          {assignmentError}
                        </p>
                      )}
                    </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setAiPanelReportId((prev) =>
                            prev === report.id ? null : report.id
                          )
                        }
                        aria-expanded={aiPanelReportId === report.id}
                        aria-controls={`admin-ai-panel-${report.id}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-xs font-semibold text-[#168C83] dark:text-[#35B8A9] hover:bg-[#F5F7F8] dark:hover:bg-[#101820]"
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {aiPanelReportId === report.id
                            ? 'Hide AI triage'
                            : 'AI triage copilot'}
                        </span>
                        {aiPanelReportId === report.id ? (
                          <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    {aiPanelReportId === report.id && (
                      <div id={`admin-ai-panel-${report.id}`}>
                        <AiSuggestionsPanel
                          scope="admin"
                          reportId={report.id}
                          accessToken={accessToken}
                          onReportUpdated={(updated) =>
                            handleAiReportUpdated(report.id, updated)
                          }
                        />
                      </div>
                    )}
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
      <section className="space-y-4 mb-8">
        <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8] flex items-center gap-2">
                <Flag className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9]" aria-hidden="true" />
                <span>Flagged reports</span>
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                Reports flagged by residents for moderation review.
              </p>
            </div>
            <div
              role="tablist"
              aria-label="Filter flags by status"
              className="inline-flex p-1 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] self-start"
            >
              {FLAG_STATUS_FILTERS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={flagStatusFilter === option.id}
                  onClick={() => setFlagStatusFilter(option.id)}
                  className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                    flagStatusFilter === option.id
                      ? 'bg-[#102A43] text-white dark:bg-[#35B8A9] dark:text-[#101820]'
                      : 'text-[#263746] dark:text-[#A6B4BF] hover:bg-white dark:hover:bg-[#192630]'
                  }`}
                >
                  {option.label}
                </button>
              ))}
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
              icon={Flag}
              title={
                flagStatusFilter === 'pending'
                  ? 'No pending flags'
                  : 'No flagged reports'
              }
              description={
                flagStatusFilter === 'pending'
                  ? 'All resident flags have been reviewed.'
                  : 'No reports match this moderation filter.'
              }
            />
          ) : (
            <div className="divide-y divide-[#E2E8F0] dark:divide-[#30414D]">
              {flags.map((flag) => (
                <FlagModerationCard
                  key={flag.id}
                  flag={flag}
                  onDecide={handleDecideFlag}
                  onSetVisibility={handleSetVisibility}
                />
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

      {/* Moderation audit trail */}
      <section className="space-y-4">
        <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8] flex items-center gap-2">
              <History className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9]" aria-hidden="true" />
              <span>Moderation audit trail</span>
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
              A record of flag decisions and report visibility changes.
            </p>
          </div>

          {historyLoading ? (
            <div className="h-32 flex items-center justify-center">
              <div className="animate-spin rounded-full h-7 w-7 border-b-2 border-[#168C83] dark:border-[#35B8A9]" />
            </div>
          ) : historyError ? (
            <ErrorBanner
              title="Unable to load moderation history"
              message={historyError}
              onRetry={fetchHistory}
            />
          ) : history.length === 0 ? (
            <EmptyState
              icon={History}
              title="No moderation actions yet"
              description="Flag decisions and report visibility changes will be recorded here."
            />
          ) : (
            <ul className="divide-y divide-[#E2E8F0] dark:divide-[#30414D]">
              {history.map((event) => (
                <li
                  key={event.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-semibold uppercase ${
                          MODERATION_ACTION_STYLES[event.action] ||
                          FLAG_STATUS_STYLES.pending
                        }`}
                      >
                        {event.action === 'flag_resolved' ? (
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        ) : event.action === 'flag_dismissed' ? (
                          <XCircle className="w-3 h-3" aria-hidden="true" />
                        ) : event.action === 'report_hidden' ? (
                          <EyeOff className="w-3 h-3" aria-hidden="true" />
                        ) : (
                          <Eye className="w-3 h-3" aria-hidden="true" />
                        )}
                        {MODERATION_ACTION_LABELS[event.action] || event.action}
                      </span>
                      {event.reportId ? (
                        <Link
                          to={`/reports/${event.reportId}`}
                          className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8] hover:text-[#168C83] dark:hover:text-[#35B8A9]"
                        >
                          {event.reference}
                        </Link>
                      ) : (
                        <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                          {event.reference}
                        </span>
                      )}
                      {event.reportTitle && (
                        <span className="text-[#64748B] dark:text-[#A6B4BF] truncate max-w-[260px]">
                          {event.reportTitle}
                        </span>
                      )}
                    </div>
                    {event.note && (
                      <p className="text-xs text-[#263746] dark:text-[#F2F6F8]">
                        {event.note}
                      </p>
                    )}
                  </div>
                  <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] shrink-0">
                    {event.actorLabel} · {formatDate(event.createdAt, true)}
                  </p>
                </li>
              ))}
            </ul>
          )}

          {historyPage.total_pages > 1 && (
            <div className="pt-2 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => goToHistoryPage(historyPage.page - 1)}
                disabled={historyPage.page <= 1}
                className="px-4 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#192630] text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Previous
              </button>
              <span className="text-xs text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
                Page {historyPage.page} of {historyPage.total_pages}
              </span>
              <button
                type="button"
                onClick={() => goToHistoryPage(historyPage.page + 1)}
                disabled={historyPage.page >= historyPage.total_pages}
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
