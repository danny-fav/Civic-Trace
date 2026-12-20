import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Flag,
  MapPin,
  ThumbsUp,
} from 'lucide-react';
import { reportsApi } from '../../services/civicService.js';
import { mapReportDetailFromApi, mapCommentFromApi } from '../../utils/reportApiMapping.js';
import { REPORT_FLAG_REASONS } from '../../utils/civicConstants.js';
import { buildPageSeo, buildReportSeo } from '../../utils/seo.js';
import { useDocumentSeo } from '../../hooks/useDocumentSeo.js';
import { useAppState } from '../../context/AppStateContext.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { SafeImage } from '../../components/SafeImage.jsx';
import { EmptyState, ErrorBanner } from '../../components/StateFeedback.jsx';
import { ReportTimeline } from '../../components/ReportTimeline.jsx';
import { ShareButtons } from '../../components/ShareButtons.jsx';

function formatDate(isoString) {
  if (!isoString) return '';
  return new Date(isoString).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function ReportDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { accessToken, isAuthenticated, isAuthLoading } = useAppState();

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [supportPending, setSupportPending] = useState(false);
  const [supportError, setSupportError] = useState('');

  // --- Comments state ---
  const [comments, setComments] = useState([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState(null);
  const [commentBody, setCommentBody] = useState('');
  const [commentSubmitting, setCommentSubmitting] = useState(false);

  // --- Flagging state (session-only; backend does not expose flag status) ---
  const [flagPanelOpen, setFlagPanelOpen] = useState(false);
  const [flagReason, setFlagReason] = useState('');
  const [flagPending, setFlagPending] = useState(false);
  const [flagged, setFlagged] = useState(false);
  // flagMessage: { type: 'success' | 'duplicate' | 'error', text, isAuth? } | null
  const [flagMessage, setFlagMessage] = useState(null);

  const reportId = Number(id);

  // Per-report SEO/social metadata; falls back to a neutral page record
  // while loading or when the report is not found.
  const seo = useMemo(() => {
    if (report) return buildReportSeo(report);
    if (loading) {
      return buildPageSeo({
        title: 'Loading report',
        description: 'Loading a civic report on CivicTrace.',
        path: `/reports/${Number.isInteger(reportId) && reportId > 0 ? reportId : ''}`,
      });
    }
    return buildPageSeo({
      title: 'Report not found',
      description: 'The requested civic report could not be located in the registry.',
      path: '/reports',
    });
  }, [report, loading, reportId]);
  useDocumentSeo(seo);

  const fetchReport = useCallback(async () => {
    if (!Number.isInteger(reportId) || reportId < 1) {
      setLoading(false);
      setError({ status: 404 });
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const data = await reportsApi.get(reportId);
      setReport(mapReportDetailFromApi(data, reportId));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [reportId]);

  // --- Comments ---
  const fetchComments = useCallback(async () => {
    if (!Number.isInteger(reportId) || reportId < 1) return;
    setCommentsLoading(true);
    setCommentsError(null);
    try {
      const data = await reportsApi.comments(reportId);
      const mapped = Array.isArray(data)
        ? data.map(mapCommentFromApi)
        : [];
      setComments(mapped);
    } catch (err) {
      setCommentsError(err.message || 'Unable to load comments.');
    } finally {
      setCommentsLoading(false);
    }
  }, [reportId]);

  const handleCommentSubmit = async (e) => {
    e.preventDefault();
    const clean = commentBody.trim();
    if (!clean) return;
    if (!isAuthenticated) return;

    setCommentSubmitting(true);
    try {
      const created = await reportsApi.addComment(reportId, { body: clean }, accessToken);
      const mapped = mapCommentFromApi(created);
      setComments((prev) => [mapped, ...prev]);
      setCommentBody('');
    } catch (err) {
      // Do not falsely update comment list on failure.
    } finally {
      setCommentSubmitting(false);
    }
  };

  const handleToggleSupport = async () => {
    if (supportPending || isAuthLoading) return;
    if (!isAuthenticated) {
      navigate('/login', { state: { from: location } });
      return;
    }
    if (!report) return;

    // Optimistic update: flip immediately, reconcile with the server result,
    // and roll back to the exact previous values on any failure.
    const previous = {
      supportedByMe: Boolean(report.supportedByMe),
      supporters: Number(report.supporters) || 0,
    };
    const optimisticSupported = !previous.supportedByMe;
    setSupportError('');
    setSupportPending(true);
    setReport((prev) =>
      prev
        ? {
            ...prev,
            supportedByMe: optimisticSupported,
            supporters: Math.max(0, prev.supporters + (optimisticSupported ? 1 : -1)),
          }
        : prev
    );

    try {
      const result = await reportsApi.toggleSupport(reportId, accessToken);
      setReport((prev) => ({
        ...prev,
        supportedByMe: result.supported,
        supporters: result.supporters_count,
      }));
    } catch (err) {
      setReport((prev) =>
        prev
          ? {
              ...prev,
              supportedByMe: previous.supportedByMe,
              supporters: previous.supporters,
            }
          : prev
      );
      setSupportError(
        err?.status === 401
          ? 'Your session expired. Sign in again to update your support.'
          : 'Unable to update your support right now. Please try again.'
      );
    } finally {
      setSupportPending(false);
    }
  };

  useEffect(() => {
    fetchReport();
    fetchComments();
  }, [fetchReport, fetchComments]);

  const handleReportClick = () => {
    if (isAuthLoading) return;
    if (!isAuthenticated) {
      // Match the ProtectedRoute convention: preserve the current URL.
      navigate('/login', { state: { from: location } });
      return;
    }
    setFlagMessage(null);
    setFlagReason('');
    setFlagPanelOpen(true);
  };

  const handleCancelFlag = () => {
    if (flagPending) return;
    setFlagPanelOpen(false);
    setFlagReason('');
    setFlagMessage(null);
  };

  const handleFlagSubmit = async () => {
    if (flagPending) return; // Prevent duplicate submissions while in flight.
    if (!flagReason) {
      setFlagMessage({ type: 'error', text: 'Please select a reason before submitting.' });
      return;
    }

    setFlagPending(true);
    setFlagMessage(null);

    try {
      const data = await reportsApi.flag(reportId, flagReason, accessToken);
      setFlagged(true);
      setFlagPanelOpen(false);
      if (data && data.created === false) {
        // 200: idempotent duplicate. Backend kept the original reason.
        setFlagMessage({
          type: 'duplicate',
          text: 'You have already flagged this report. Your original flag was kept and was not changed.',
        });
      } else {
        // 201: first flag created.
        setFlagMessage({
          type: 'success',
          text: 'Report flagged. Thank you for helping keep CivicTrace accurate.',
        });
      }
    } catch (err) {
      const status = err && err.status;
      if (status === 400) {
        const reasonMsg =
          (err.data && Array.isArray(err.data.reason) && err.data.reason[0]) ||
          'Please choose a valid reason.';
        setFlagMessage({ type: 'error', text: reasonMsg });
      } else if (status === 401) {
        setFlagMessage({
          type: 'error',
          text: 'Your sign-in session has expired. Please sign in again to flag this report.',
          isAuth: true,
        });
      } else if (status === 404) {
        setFlagMessage({ type: 'error', text: 'This report could not be found.' });
      } else if (status === 429) {
        setFlagMessage({
          type: 'error',
          text: 'You have reached the limit for flagging reports right now. Please wait a little and try again.',
        });
      } else {
        setFlagMessage({
          type: 'error',
          text: 'Unable to submit your flag right now. Please check your connection and try again.',
        });
      }
      // Keep the panel open so the user can correct or retry.
      setFlagPanelOpen(true);
    } finally {
      setFlagPending(false);
    }
  };

  // Loading state
  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="animate-pulse space-y-6">
          <div className="h-4 bg-[#E2E8F0] dark:bg-[#30414D] rounded w-48" />
          <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-4">
            <div className="h-5 bg-[#E2E8F0] dark:bg-[#30414D] rounded w-32" />
            <div className="h-8 bg-[#E2E8F0] dark:bg-[#30414D] rounded w-3/4" />
            <div className="h-4 bg-[#E2E8F0] dark:bg-[#30414D] rounded w-56" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-8 space-y-6">
              <div className="h-64 bg-[#E2E8F0] dark:bg-[#30414D] rounded-lg" />
              <div className="h-32 bg-[#E2E8F0] dark:bg-[#30414D] rounded-lg" />
            </div>
            <div className="lg:col-span-4 space-y-6">
              <div className="h-32 bg-[#E2E8F0] dark:bg-[#30414D] rounded-lg" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Not-found state (404 or invalid ID)
  if (error?.status === 404 || (error && !error.status)) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <EmptyState
          title="Report not found"
          description="The requested civic report could not be located in the registry."
          actionLabel="Return to explore reports"
          onAction={() => (window.location.href = '/reports')}
        />
      </div>
    );
  }

  // Error state (non-404) with retry
  if (error) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12">
        <EmptyState
          title="Unable to load report"
          description="There was a problem retrieving this report. Please try again."
          actionLabel="Retry"
          onAction={fetchReport}
        />
      </div>
    );
  }

  if (!report) {
    return null;
  }

  const formattedDate = formatDate(report.createdAt);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#64748B] dark:text-[#A6B4BF]">
        <div className="flex items-center gap-2">
          <Link
            to="/reports"
            className="inline-flex items-center gap-1 font-medium text-[#168C83] dark:text-[#35B8A9] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Explore reports</span>
          </Link>
          <span aria-hidden="true">/</span>
          <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
            {report.reference}
          </span>
        </div>
        <span>Submitted {formattedDate}</span>
      </div>

      {/* Report Header */}
      <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
          <div className="space-y-3 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#64748B] dark:text-[#A6B4BF]">
              <StatusBadge status={report.status} size="md" />
              <span>{report.category}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{report.reference}</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold text-[#102A43] dark:text-[#F2F6F8] tracking-tight leading-snug">
              {report.title}
            </h1>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#263746] dark:text-[#A6B4BF]">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9]" aria-hidden="true" />
                <span>
                  {report.location} ({report.lga}, {report.state})
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-[#64748B]" aria-hidden="true" />
                <span>{formattedDate}</span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap lg:flex-col items-stretch gap-2.5 shrink-0">
            <ShareButtons
              url={
                typeof window !== 'undefined' && window.location
                  ? `${window.location.origin}/reports/${report.id}`
                  : `/reports/${report.id}`
              }
              title={report.title}
            />
            <button
              type="button"
              onClick={handleToggleSupport}
              disabled={supportPending || isAuthLoading}
              aria-busy={supportPending}
              aria-label={
                report.supportedByMe
                  ? 'Remove your support for this report'
                  : 'Show your support for this report'
              }
              className={`px-4 py-2 rounded border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                report.supportedByMe
                  ? 'border-[#168C83] dark:border-[#35B8A9] bg-[#168C83] dark:bg-[#35B8A9] text-white dark:text-[#101820] disabled:opacity-60 disabled:cursor-not-allowed'
                  : 'border-[#CBD5E1] dark:border-[#30414D] text-[#263746] dark:text-[#A6B4BF] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] disabled:opacity-50 disabled:cursor-not-allowed'
              }`}
            >
              <ThumbsUp className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {report.supportedByMe ? 'Supported' : 'Support'} ({report.supporters})
              </span>
            </button>
            {supportError && (
              <p
                role="alert"
                className="text-[11px] text-red-700 dark:text-red-300 max-w-[220px]"
              >
                {supportError}
              </p>
            )}
            <button
              type="button"
              onClick={handleReportClick}
              disabled={flagged || flagPending || isAuthLoading}
              aria-label={flagged ? 'This report is flagged' : 'Report this report for moderation'}
              className={`px-4 py-2 rounded border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                flagged
                  ? 'border-[#CBD5E1] dark:border-[#30414D] text-[#94A3B8] dark:text-[#64748B] cursor-default'
                  : 'border-[#CBD5E1] dark:border-[#30414D] text-[#263746] dark:text-[#A6B4BF] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] disabled:opacity-50 disabled:cursor-not-allowed'
              }`}
            >
              <Flag className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{flagged ? 'Flagged' : 'Report this'}</span>
            </button>
            {flagMessage && (flagMessage.type === 'success' || flagMessage.type === 'duplicate') && (
              <p
                role="status"
                className={`text-xs px-1 leading-relaxed ${
                  flagMessage.type === 'duplicate'
                    ? 'text-[#64748B] dark:text-[#A6B4BF]'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {flagMessage.text}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Inline flag panel (shown only when the user opts to report this report) */}
      {flagPanelOpen && (
        <section
          aria-label="Report this report"
          className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-3"
        >
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
              Report this report for moderation
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
              Tell us why this report should be reviewed. Your flag is private and is not shown to other residents.
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="flag-reason"
              className="block text-xs font-medium text-[#263746] dark:text-[#A6B4BF]"
            >
              Reason
            </label>
            <select
              id="flag-reason"
              value={flagReason}
              onChange={(e) => setFlagReason(e.target.value)}
              disabled={flagPending}
              className="w-full h-10 px-3 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
            >
              <option value="" disabled>
                Select a reason
              </option>
              {REPORT_FLAG_REASONS.map((reason) => (
                <option key={reason.value} value={reason.value}>
                  {reason.label}
                </option>
              ))}
            </select>
          </div>

          {flagMessage && flagMessage.type === 'error' && (
            <p role="alert" className="text-xs text-red-700 dark:text-red-400 leading-relaxed">
              {flagMessage.text}
              {flagMessage.isAuth && (
                <>
                  {' '}
                  <Link
                    to="/login"
                    state={{ from: location }}
                    className="font-semibold underline hover:no-underline"
                  >
                    Sign in
                  </Link>
                </>
              )}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleCancelFlag}
              disabled={flagPending}
              className="px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-xs font-semibold text-[#263746] dark:text-[#A6B4BF] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleFlagSubmit}
              disabled={!flagReason || flagPending}
              className="px-3 py-1.5 rounded bg-[#168C83] dark:bg-[#35B8A9] text-white dark:text-[#101820] text-xs font-semibold hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {flagPending ? 'Submitting…' : 'Submit flag'}
            </button>
          </div>
        </section>
      )}

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left 8 Columns: Evidence, Narrative */}
        <div className="lg:col-span-8 space-y-6">
          {/* Photographic Evidence */}
          <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Submitted photographs &amp; field evidence
              </h2>
              <span className="text-xs text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
                {report.photos.length} {report.photos.length === 1 ? 'photo' : 'photos'}
              </span>
            </div>

            {report.photos.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {report.photos.map((photo, idx) => (
                  <figure
                    key={photo.id || idx}
                    className={`rounded-lg overflow-hidden border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] ${
                      idx === 0 && report.photos.length % 2 === 1 ? 'sm:col-span-2' : ''
                    }`}
                  >
                    <SafeImage
                      src={photo.url}
                      alt={photo.caption || report.title}
                      fallbackLabel="Report photo"
                      className="w-full h-64 object-cover"
                    />
                    <figcaption className="p-3 text-xs text-[#263746] dark:text-[#A6B4BF] space-y-0.5">
                      <p className="font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                        Evidence
                      </p>
                      {photo.caption && <p>{photo.caption}</p>}
                      {photo.uploadedAt && (
                        <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
                          {formatDate(photo.uploadedAt)}
                        </p>
                      )}
                    </figcaption>
                  </figure>
                ))}
              </div>
            ) : (
              <div className="p-6 rounded bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D] text-sm text-[#64748B] dark:text-[#A6B4BF]">
                No photographs were attached to this submission.
              </div>
            )}
          </section>

          {/* Resolution timeline */}
          <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Resolution timeline
              </h2>
              <span className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                {report.statusHistory.length}{' '}
                {report.statusHistory.length === 1 ? 'update' : 'updates'}
                {report.resolutionPhotos.length > 0
                  ? ` · ${report.resolutionPhotos.length} evidence ${
                      report.resolutionPhotos.length === 1 ? 'photo' : 'photos'
                    }`
                  : ''}
              </span>
            </div>
            <ReportTimeline report={report} />
          </section>

          {/* Description */}
          <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-3">
            <h2 className="text-lg font-semibold text-[#102A43] dark:text-[#F2F6F8]">
              Issue description
            </h2>
            <p className="text-sm sm:text-base text-[#263746] dark:text-[#A6B4BF] leading-relaxed max-w-prose">
              {report.description}
            </p>
          </section>
        </div>

        {/* Right 4 Columns: Location, Report metadata */}
        <aside className="lg:col-span-4 space-y-6">
          {/* Location Coordinates */}
          <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
              Location coordinates
            </h3>
            {report.coordinates ? (
              <div className="space-y-2">
                <div className="rounded overflow-hidden border border-[#E2E8F0] dark:border-[#30414D] bg-[#102A43] text-white px-3 py-2.5">
                  <p className="font-semibold truncate text-xs">{report.location}</p>
                  <p className="font-mono text-[11px] text-slate-300 tabular-nums mt-0.5">
                    {report.coordinates.lat.toFixed(4)}° N, {report.coordinates.lng.toFixed(4)}° E
                  </p>
                </div>
                <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                  {report.lga}, {report.state}
                </p>
              </div>
            ) : (
              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                Coordinates not available for this report.
              </p>
            )}
          </div>

          {/* Report Metadata */}
          <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
              Report information
            </h3>
            <dl className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#64748B] dark:text-[#A6B4BF]">Reference</dt>
                <dd className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                  {report.reference}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#64748B] dark:text-[#A6B4BF]">Reporter</dt>
                <dd className="font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                  {report.reporterDisplay}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#64748B] dark:text-[#A6B4BF]">Priority</dt>
                <dd className="font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                  {report.priority}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#64748B] dark:text-[#A6B4BF]">Submitted</dt>
                <dd className="font-semibold text-[#102A43] dark:text-[#F2F6F8] tabular-nums">
                  {formattedDate}
                </dd>
              </div>
              {report.updatedAt && report.updatedAt !== report.createdAt && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#64748B] dark:text-[#A6B4BF]">Last updated</dt>
                  <dd className="font-semibold text-[#102A43] dark:text-[#F2F6F8] tabular-nums">
                    {formatDate(report.updatedAt)}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </aside>
      </div>

      {/* Comments Section */}
      <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#102A43] dark:text-[#F2F6F8]">
              Comments
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
              {comments.length} {comments.length === 1 ? 'comment' : 'comments'}
            </p>
          </div>
        </div>

        {commentsLoading ? (
          <div className="h-32 flex items-center justify-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#168C83] dark:border-[#35B8A9]" />
          </div>
        ) : commentsError ? (
          <ErrorBanner
            title="Unable to load comments"
            message={commentsError}
            onRetry={fetchComments}
          />
        ) : comments.length === 0 ? (
          <EmptyState
            title="No comments yet"
            description="Be the first to share your thoughts on this report."
            actionLabel={isAuthenticated ? 'Add a comment' : 'Sign in to comment'}
            onAction={() => {
              if (isAuthenticated) {
                // Focus will go to the textarea below
              } else {
                navigate('/login', { state: { from: location } });
              }
            }}
          />
        ) : (
          <div className="space-y-4">
            {comments.map((comment) => (
              <div
                key={comment.id}
                className="p-4 rounded bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D] space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-[#64748B] dark:text-[#A6B4BF]">
                  <span className="font-semibold">{comment.author}</span>
                  <span>{new Date(comment.createdAt).toLocaleDateString('en-NG', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}</span>
                </div>
                <p className="text-sm text-[#263746] dark:text-[#A6B4BF]">{comment.body}</p>
              </div>
            ))}
          </div>
        )}

        {isAuthenticated && (
          <form onSubmit={handleCommentSubmit} className="space-y-3">
            <div className="relative">
              <textarea
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                placeholder="Write a comment..."
                rows={3}
                disabled={commentSubmitting}
                className="w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8] focus:border-[#168C83] dark:focus:border-[#35B8A9] focus:outline-none"
              />
              {commentSubmitting && (
                <span className="absolute right-3 top-3 text-xs text-[#64748B] dark:text-[#A6B4BF]">Submitting…</span>
              )}
            </div>
            <button
              type="submit"
              disabled={!commentBody.trim() || commentSubmitting}
              className="px-4 py-2 rounded text-sm font-semibold text-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820]"
            >
              {commentSubmitting ? 'Submitting…' : 'Post comment'}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}