import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ExternalLink,
  FileText,
  ImagePlus,
  Loader2,
  MapPin,
  ThumbsUp,
  X,
} from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { SafeImage } from '../../components/SafeImage.jsx';
import { SlaBadge } from '../../components/SlaBadge.jsx';
import { ReportTimeline } from '../../components/ReportTimeline.jsx';
import { ReportTriageSummary } from '../../components/TriageSummaryCard.jsx';
import { AiSuggestionsPanel } from '../../components/AiSuggestionsPanel.jsx';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../../components/StateFeedback.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { authorityReportsApi, reportsApi } from '../../services/civicService.js';
import { mapPhotoFromApi, mapReportDetailFromApi } from '../../utils/reportApiMapping.js';
import {
  MAX_IMAGE_BYTES,
  compressImageFile,
  validateImageFile,
} from '../../utils/imageTools.js';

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

  // --- Resolution evidence upload state ---
  const fileInputRef = useRef(null);
  const [evidenceFile, setEvidenceFile] = useState(null);
  const [evidencePreview, setEvidencePreview] = useState('');
  const [evidenceBusy, setEvidenceBusy] = useState(false);
  const [evidenceCaption, setEvidenceCaption] = useState('');
  const [evidenceUploading, setEvidenceUploading] = useState(false);
  const [evidenceError, setEvidenceError] = useState(null);
  const [evidenceSuccess, setEvidenceSuccess] = useState('');
  const [triageRefreshKey, setTriageRefreshKey] = useState(0);

  const handleTriagePriorityApplied = useCallback((newPriority) => {
    if (!newPriority) return;
    setReport((prev) => (prev ? { ...prev, priority: newPriority } : prev));
  }, []);

  const handleAiReportUpdated = useCallback((updated, response) => {
    if (updated) {
      setReport((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          ...(updated.priority ? { priority: updated.priority } : {}),
          ...(updated.category_name ? { category: updated.category_name } : {}),
          ...(updated.category_slug ? { categorySlug: updated.category_slug } : {}),
        };
      });
    }
    const applied = response?.applied;
    if (applied === 'category' || applied === 'priority') {
      setTriageRefreshKey((key) => key + 1);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (evidencePreview) URL.revokeObjectURL(evidencePreview);
    };
  }, [evidencePreview]);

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

  const clearEvidenceFile = () => {
    setEvidenceFile(null);
    setEvidencePreview('');
    setEvidenceError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleEvidenceFileChange = async (e) => {
    const file = e.target.files?.[0] || null;
    if (e.target) e.target.value = '';
    setEvidenceError(null);
    setEvidenceSuccess('');
    if (!file) {
      setEvidenceFile(null);
      setEvidencePreview('');
      return;
    }
    const validationError = validateImageFile(file);
    if (validationError) {
      setEvidenceError(validationError);
      setEvidenceFile(null);
      setEvidencePreview('');
      return;
    }

    setEvidenceBusy(true);
    try {
      // Compress closure evidence on-device before upload to reduce mobile
      // data usage and keep the upload within the server's 5 MB cap.
      const optimized = await compressImageFile(file, {
        maxDimension: 1600,
        quality: 0.82,
        maxBytes: MAX_IMAGE_BYTES,
      });
      if (optimized.size > MAX_IMAGE_BYTES) {
        setEvidenceError('Image must be 5 MB or smaller.');
        setEvidenceFile(null);
        setEvidencePreview('');
        return;
      }
      setEvidenceFile(optimized);
      setEvidencePreview(URL.createObjectURL(optimized));
    } catch {
      setEvidenceError('Unable to process that image. Try a different photo.');
      setEvidenceFile(null);
      setEvidencePreview('');
    } finally {
      setEvidenceBusy(false);
    }
  };

  const handleEvidenceUpload = async (e) => {
    e.preventDefault();
    if (!evidenceFile || evidenceUploading || evidenceBusy || !report) return;

    setEvidenceError(null);
    setEvidenceSuccess('');
    setEvidenceUploading(true);

    try {
      const formData = new FormData();
      formData.append('image', evidenceFile);
      const trimmedCaption = evidenceCaption.trim();
      if (trimmedCaption) formData.append('caption', trimmedCaption);

      const created = await authorityReportsApi.uploadResolutionEvidence(
        reportId,
        formData,
        accessToken
      );
      const mappedPhoto = mapPhotoFromApi(created);
      setReport((prev) =>
        prev
          ? {
              ...prev,
              resolutionPhotos: [mappedPhoto, ...(prev.resolutionPhotos || [])],
            }
          : prev
      );
      setEvidenceFile(null);
      setEvidencePreview('');
      setEvidenceCaption('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      setEvidenceSuccess(
        'Resolution evidence uploaded and published to the public timeline.'
      );
      setTimeout(() => setEvidenceSuccess(''), 4000);
    } catch (err) {
      const status = err && err.status;
      if (status === 400) {
        const imageMsg =
          err.data && Array.isArray(err.data.image) && err.data.image[0];
        setEvidenceError(
          imageMsg ||
            (err.data && err.data.detail) ||
            err.message ||
            'The evidence upload was rejected.'
        );
      } else if (status === 401) {
        setEvidenceError(
          'Your sign-in session has expired. Please sign in again to upload evidence.'
        );
      } else if (status === 403) {
        setEvidenceError(
          'You do not have permission to upload evidence for this report.'
        );
      } else if (status === 404) {
        setEvidenceError('This report could not be found.');
      } else {
        setEvidenceError(
          'Unable to upload evidence right now. Please check your connection and try again.'
        );
      }
    } finally {
      setEvidenceUploading(false);
    }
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
                <SlaBadge report={report} size="md" />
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

          <ReportTriageSummary
            reportId={report.id}
            accessToken={accessToken}
            onPriorityApplied={handleTriagePriorityApplied}
            refreshKey={triageRefreshKey}
            scope="authority"
          />

          <AiSuggestionsPanel
            scope="authority"
            reportId={report.id}
            accessToken={accessToken}
            onReportUpdated={handleAiReportUpdated}
          />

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

          {/* Resolution evidence */}
          <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Resolution evidence
              </h2>
              <span className="text-xs text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
                {report.resolutionPhotos.length}/4 photos
              </span>
            </div>

            {report.resolutionPhotos.length === 0 ? (
              <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
                No resolution evidence has been uploaded yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {report.resolutionPhotos.map((photo) => (
                  <figure
                    key={photo.id}
                    className="rounded-lg overflow-hidden border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820]"
                  >
                    <SafeImage
                      src={photo.url}
                      alt={photo.caption || 'Resolution evidence'}
                      fallbackLabel="Resolution evidence"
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

            {report.status === 'Resolved' ? (
              report.resolutionPhotos.length >= 4 ? (
                <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] border-t border-[#E2E8F0] dark:border-[#30414D] pt-3">
                  Maximum of 4 resolution evidence photos reached for this report.
                </p>
              ) : (
                <form
                  onSubmit={handleEvidenceUpload}
                  className="space-y-3 border-t border-[#E2E8F0] dark:border-[#30414D] pt-4"
                >
                  <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                    Publish photos of the completed work. Uploaded evidence appears
                    on the public resolution timeline.
                  </p>

                  <div className="space-y-1">
                    <label
                      htmlFor="evidence-caption"
                      className="block text-xs font-medium text-[#102A43] dark:text-[#F2F6F8]"
                    >
                      Caption (optional)
                    </label>
                    <input
                      id="evidence-caption"
                      type="text"
                      maxLength={255}
                      value={evidenceCaption}
                      onChange={(e) => setEvidenceCaption(e.target.value)}
                      disabled={evidenceUploading || evidenceBusy}
                      placeholder="e.g. Pothole patched and road reopened"
                      className="w-full px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-xs text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50"
                    />
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleEvidenceFileChange}
                    className="sr-only"
                    aria-label="Choose resolution evidence photo"
                  />

                  {evidencePreview ? (
                    <div className="relative rounded-lg overflow-hidden border border-[#E2E8F0] dark:border-[#30414D] w-full max-w-xs">
                      <img
                        src={evidencePreview}
                        alt="Selected resolution evidence preview"
                        className="w-full h-36 object-cover"
                      />
                      <button
                        type="button"
                        onClick={clearEvidenceFile}
                        disabled={evidenceUploading || evidenceBusy}
                        aria-label="Remove selected photo"
                        className="absolute top-1 right-1 p-1 rounded bg-white/90 dark:bg-[#192630]/90 text-red-700 dark:text-red-300 disabled:opacity-50"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={evidenceUploading || evidenceBusy}
                      aria-busy={evidenceBusy || undefined}
                      className="w-full border border-dashed border-[#CBD5E1] dark:border-[#30414D] rounded-lg p-4 text-center hover:bg-[#F5F7F8] dark:hover:bg-[#101820] transition-colors disabled:opacity-50"
                    >
                      {evidenceBusy ? (
                        <Loader2
                          className="w-5 h-5 mx-auto text-[#168C83] dark:text-[#35B8A9] mb-1 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <ImagePlus
                          className="w-5 h-5 mx-auto text-[#168C83] dark:text-[#35B8A9] mb-1"
                          aria-hidden="true"
                        />
                      )}
                      <span className="block text-xs font-medium text-[#102A43] dark:text-[#F2F6F8]">
                        {evidenceBusy ? 'Optimising photo on your device…' : 'Choose a closure photo'}
                      </span>
                      <span className="block text-[11px] text-[#64748B] dark:text-[#A6B4BF] mt-0.5">
                        JPEG, PNG, or WebP (max 5 MB; resized automatically)
                      </span>
                    </button>
                  )}

                  {evidenceError && (
                    <p
                      role="alert"
                      className="text-xs text-red-700 dark:text-red-300 leading-relaxed"
                    >
                      {evidenceError}
                    </p>
                  )}
                  {evidenceSuccess && (
                    <p
                      role="status"
                      className="text-xs text-emerald-700 dark:text-emerald-300 leading-relaxed"
                    >
                      {evidenceSuccess}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={!evidenceFile || evidenceUploading || evidenceBusy}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {evidenceUploading || evidenceBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {evidenceBusy
                        ? 'Optimising…'
                        : evidenceUploading
                        ? 'Uploading…'
                        : 'Publish evidence'}
                    </span>
                  </button>
                </form>
              )
            ) : (
              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] border-t border-[#E2E8F0] dark:border-[#30414D] pt-3">
                Resolution evidence can be uploaded after this report is marked{' '}
                <span className="font-semibold">Resolved</span>.
                {report.status === 'In Progress'
                  ? ' Publish the "Resolved" update in Status management first.'
                  : ''}
              </p>
            )}
          </section>

          {/* Per-report timeline */}
          <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Report timeline
              </h2>
              <Link
                to="/authority/activity"
                className="text-xs font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline"
              >
                Organization activity
              </Link>
            </div>
            <ReportTimeline report={report} />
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