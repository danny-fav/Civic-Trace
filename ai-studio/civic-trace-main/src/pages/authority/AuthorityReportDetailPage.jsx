import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ExternalLink,
  FileText,
  MapPin,
  ThumbsUp,
} from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { SafeImage } from '../../components/SafeImage.jsx';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../../components/StateFeedback.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { authorityReportsApi, reportsApi } from '../../services/civicService.js';
import { mapReportDetailFromApi } from '../../utils/reportApiMapping.js';

// Authority status transitions — must mirror the backend matrix exactly
// (core/serializers.py REPORT_STATUS_TRANSITIONS). Resolved/Rejected have no
// authority transitions (platform-admin only).
const AUTHORITY_TRANSITIONS = {
  Submitted: ['Under Review', 'Needs Information', 'Rejected'],
  'Under Review': ['Accepted', 'Needs Information', 'Rejected'],
  Accepted: ['In Progress'],
  'In Progress': ['Resolved'],
  'Needs Information': ['Under Review', 'Rejected'],
  Resolved: [],
  Rejected: [],
};

// Statuses that require a non-empty reason (matches backend STATUS_REASON_REQUIRED).
const REASON_REQUIRED_STATUSES = ['Needs Information', 'Rejected'];
const REASON_MAX_LENGTH = 255;

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-NG', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function AuthorityReportDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { accessToken } = useAppState();

  const reportId = Number(id);

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [nextStatus, setNextStatus] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState(null); // { message, isAuth?, stale? }
  const [submitting, setSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');

  const fetchReport = useCallback(async () => {
    if (!Number.isInteger(reportId) || reportId < 1) {
      setReport(null);
      setLoadError({ status: 404, message: 'Report not found.' });
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError(null);

    try {
      const data = await reportsApi.get(reportId);
      const mapped = mapReportDetailFromApi(data, reportId);
      setReport(mapped);
      const valid = AUTHORITY_TRANSITIONS[mapped.status] || [];
      setNextStatus(valid[0] || '');
    } catch (err) {
      setReport(null);
      setLoadError(err);
    } finally {
      setLoading(false);
    }
  }, [reportId]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const validTransitions = report ? AUTHORITY_TRANSITIONS[report.status] || [] : [];
  const reasonRequired = REASON_REQUIRED_STATUSES.includes(nextStatus);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || !report) return;

    setFormError(null);
    setSuccessMessage('');

    if (!nextStatus) {
      setFormError({ message: 'Select a status to transition to.' });
      return;
    }
    if (!validTransitions.includes(nextStatus)) {
      setFormError({
        message: `Cannot transition from '${report.status}' to '${nextStatus}'.`,
      });
      return;
    }

    const trimmedReason = note.trim();
    if (reasonRequired && !trimmedReason) {
      setFormError({
        message: `A reason is required when changing status to '${nextStatus}'.`,
      });
      return;
    }

    const payload = { new_status: nextStatus };
    if (trimmedReason) payload.reason = trimmedReason;

    setSubmitting(true);
    try {
      const data = await authorityReportsApi.updateStatus(reportId, payload, accessToken);
      const updated = mapReportDetailFromApi(data, reportId);
      setReport(updated);
      const newValid = AUTHORITY_TRANSITIONS[updated.status] || [];
      setNextStatus(newValid[0] || '');
      setNote('');
      setSuccessMessage(`Report ${updated.reference} updated to "${updated.status}".`);
      setTimeout(() => setSuccessMessage(''), 4000);
    } catch (err) {
      const status = err && err.status;
      if (status === 400) {
        const newStatusMsg =
          err.data && Array.isArray(err.data.new_status) && err.data.new_status[0];
        const reasonMsg = err.data && Array.isArray(err.data.reason) && err.data.reason[0];
        setFormError({
          message:
            newStatusMsg ||
            reasonMsg ||
            err.message ||
            'The status update was rejected. Please check the reason and try again.',
        });
      } else if (status === 401) {
        setFormError({
          message: 'Your sign-in session has expired. Please sign in again to update this report.',
          isAuth: true,
        });
      } else if (status === 403) {
        setFormError({
          message:
            'You do not have permission to update this report. It may not be assigned to your organization.',
        });
      } else if (status === 404) {
        setFormError({ message: 'This report could not be found.' });
      } else if (status === 409) {
        setFormError({
          message:
            'This report was updated by someone else. Refresh to see the latest status before trying again.',
          stale: true,
        });
      } else {
        setFormError({
          message: 'Unable to update the report right now. Please check your connection and try again.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefreshAfterStale = () => {
    setFormError(null);
    fetchReport();
  };

  if (loading) {
    return (
      <DashboardLayout roleScope="authority">
        <LoadingSkeleton rows={4} />
      </DashboardLayout>
    );
  }

  if (loadError) {
    const isNotFound = loadError.status === 404;
    return (
      <DashboardLayout
        roleScope="authority"
        title={isNotFound ? 'Report not found' : 'Unable to load report'}
      >
        {isNotFound ? (
          <EmptyState
            title="Ticket reference not found"
            description="Return to the triage queue to select an active report."
            actionLabel="Back to report queue"
            onAction={() => navigate('/authority/reports')}
          />
        ) : (
          <ErrorBanner
            title="Unable to load report"
            message={loadError.message || 'Failed to load the report.'}
            onRetry={fetchReport}
          />
        )}
      </DashboardLayout>
    );
  }

  if (!report) return null;

  const createdLabel = formatDate(report.createdAt);
  const updatedLabel = formatDate(report.updatedAt);

  return (
    <DashboardLayout roleScope="authority">
      {/* Top Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs">
          <Link
            to="/authority/reports"
            className="inline-flex items-center gap-1 font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to report queue</span>
          </Link>
          <span aria-hidden="true" className="text-[#64748B]">/</span>
          <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
            {report.reference}
          </span>
        </div>

        <Link
          to={`/reports/${report.id}`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline"
        >
          <span>View public transparency page</span>
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>

      {successMessage && (
        <div
          role="status"
          className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg p-3.5 flex items-center gap-2 text-sm text-emerald-800 dark:text-emerald-200"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{successMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 cols: Report detail + photos */}
        <div className="lg:col-span-7 space-y-6">
          <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <StatusBadge status={report.status} size="md" />
                <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                  {report.reference}
                </span>
                <span className="text-[#64748B] dark:text-[#A6B4BF]">· {report.priority} priority</span>
              </div>
              <span className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                Reported by {report.reporterDisplay || 'Resident'}
              </span>
            </div>

            <h1 className="text-xl font-bold text-[#102A43] dark:text-[#F2F6F8] leading-snug">
              {report.title}
            </h1>

            <p className="text-sm text-[#263746] dark:text-[#A6B4BF] leading-relaxed">
              {report.description}
            </p>

            <div className="pt-2 flex flex-wrap gap-4 text-xs text-[#64748B] dark:text-[#A6B4BF]">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9]" />
                {report.location}
              </span>
              <span>Category: {report.category}</span>
              {createdLabel && (
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9]" />
                  Reported {createdLabel}
                </span>
              )}
              {updatedLabel && <span>Updated {updatedLabel}</span>}
            </div>
          </section>

          {/* Submitted Photos */}
          <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Resident photographs
              </h2>
              <span className="inline-flex items-center gap-1.5 text-xs text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
                <ThumbsUp className="w-3.5 h-3.5 text-[#168C83] dark:text-[#35B8A9]" />
                {report.supporters} supporters
              </span>
            </div>
            {report.photos.length === 0 ? (
              <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
                No photos attached to this report.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {report.photos.map((photo) => (
                  <figure
                    key={photo.id}
                    className="rounded-lg overflow-hidden border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820]"
                  >
                    <SafeImage
                      src={photo.url}
                      alt={photo.caption || 'Report photograph'}
                      fallbackLabel="Report photo"
                      className="w-full h-44 object-cover"
                    />
                    {photo.caption && (
                      <figcaption className="p-3 text-xs text-[#263746] dark:text-[#A6B4BF]">
                        {photo.caption}
                      </figcaption>
                    )}
                  </figure>
                ))}
              </div>
            )}
          </section>

          {/* A per-report timeline is not embedded in the detail response;
              organization-wide status changes live on the Activity page. */}
          <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-2">
            <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
              Update history
            </h2>
            <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
              A detailed per-report timeline is not shown on this page; the current status is
              displayed above. Organization-wide status changes for your agency are available on the{' '}
              <Link
                to="/authority/activity"
                className="font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline"
              >
                Authority Activity
              </Link>{' '}
              page.
            </p>
          </section>
        </div>

        {/* Right 5 cols: Status management form */}
        <aside className="lg:col-span-5 bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-5 lg:sticky lg:top-24">
          <div className="border-b border-[#E2E8F0] dark:border-[#30414D] pb-4 space-y-1">
            <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
              Status management
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
              Current status: <span className="font-semibold">{report.status}</span>
            </p>
          </div>

          {validTransitions.length === 0 ? (
            <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
              No status transitions are available for a report in{' '}
              <span className="font-semibold">{report.status}</span>.
            </p>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="authority-next-status"
                  className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                >
                  Transition report status
                </label>
                <select
                  id="authority-next-status"
                  value={nextStatus}
                  onChange={(e) => {
                    setNextStatus(e.target.value);
                    setFormError(null);
                  }}
                  disabled={submitting}
                  className="w-full px-3 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                >
                  {validTransitions.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="authority-public-note"
                    className="block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]"
                  >
                    Internal status update reason{' '}
                    {reasonRequired && (
                      <span className="text-red-600 dark:text-red-400">*</span>
                    )}
                  </label>
                  <span className="text-[11px] text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
                    {note.length}/{REASON_MAX_LENGTH}
                  </span>
                </div>
                <textarea
                  id="authority-public-note"
                  rows={4}
                  maxLength={REASON_MAX_LENGTH}
                  value={note}
                  onChange={(e) => {
                    setNote(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  disabled={submitting}
                  placeholder={
                    nextStatus === 'Rejected'
                      ? 'State the reason why this report is being rejected...'
                      : nextStatus === 'Needs Information'
                        ? 'Specify what information is needed from the resident...'
                        : 'Document the update or milestone (optional)...'
                  }
                  className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                />
                {reasonRequired && (
                  <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                    A reason is required for this transition.
                  </p>
                )}
              </div>

              {formError && (
                <div
                  role="alert"
                  className="rounded border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-3 space-y-2"
                >
                  <p className="text-xs text-red-700 dark:text-red-300 leading-relaxed">
                    {formError.message}
                  </p>
                  {formError.isAuth && (
                    <Link
                      to="/login"
                      state={{ from: location }}
                      className="text-xs font-semibold text-[#168C83] dark:text-[#35B8A9] underline hover:no-underline"
                    >
                      Sign in
                    </Link>
                  )}
                  {formError.stale && (
                    <button
                      type="button"
                      onClick={handleRefreshAfterStale}
                      className="text-xs font-semibold text-[#168C83] dark:text-[#35B8A9] underline hover:no-underline"
                    >
                      Refresh report
                    </button>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !nextStatus}
                className={`w-full py-2.5 rounded text-sm font-semibold text-white transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                  nextStatus === 'Rejected'
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820]'
                }`}
              >
                <FileText className="w-4 h-4" aria-hidden="true" />
                <span>{submitting ? 'Submitting…' : `Publish "${nextStatus}" update`}</span>
              </button>
            </form>
          )}
        </aside>
      </div>
    </DashboardLayout>
  );
}