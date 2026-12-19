import { CheckCircle2, FileText, ImagePlus } from 'lucide-react';
import { SafeImage } from './SafeImage.jsx';

function formatTimestamp(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function EvidenceGrid({ photos }) {
  return (
    <div className="mt-3 space-y-2">
      <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#168C83] dark:text-[#35B8A9]">
        <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
        <span>
          Resolution evidence · {photos.length}{' '}
          {photos.length === 1 ? 'photo' : 'photos'}
        </span>
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {photos.map((photo, idx) => (
          <figure
            key={photo.id || idx}
            className="rounded-lg overflow-hidden border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820]"
          >
            <SafeImage
              src={photo.url}
              alt={photo.caption || 'Resolution evidence'}
              fallbackLabel="Resolution evidence"
              className="w-full h-44 object-cover"
            />
            <figcaption className="p-3 text-xs text-[#263746] dark:text-[#A6B4BF] space-y-0.5">
              {photo.caption && (
                <p className="font-medium text-[#102A43] dark:text-[#F2F6F8]">
                  {photo.caption}
                </p>
              )}
              {photo.uploadedAt && (
                <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
                  Uploaded {formatDate(photo.uploadedAt)}
                </p>
              )}
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}

/**
 * Public transparency timeline for a report.
 *
 * Renders the submission event, every recorded status transition (with a
 * safe role-based actor label and optional reason), and the resolution
 * evidence photos attached to the Resolved milestone.
 */
export function ReportTimeline({ report }) {
  if (!report) return null;

  const entries = Array.isArray(report.statusHistory)
    ? report.statusHistory
    : [];
  const resolutionPhotos = Array.isArray(report.resolutionPhotos)
    ? report.resolutionPhotos
    : [];
  const hasResolvedEntry = entries.some(
    (entry) => entry.newStatus === 'Resolved'
  );

  const items = [
    {
      key: 'submitted',
      title: 'Submitted',
      actorLabel: report.reporterDisplay || 'Resident',
      changedAt: report.createdAt,
      description: `Report ${report.reference} submitted under ${report.category}.`,
    },
    ...entries.map((entry, index) => ({
      key: `status-${index}`,
      title: entry.newStatus,
      previousStatus: entry.previousStatus,
      actorLabel: entry.actorLabel,
      changedAt: entry.changedAt,
      reason: entry.reason,
      isResolved: entry.newStatus === 'Resolved',
    })),
  ];

  if (resolutionPhotos.length > 0 && !hasResolvedEntry) {
    items.push({
      key: 'resolution-evidence',
      title: 'Resolution evidence',
      actorLabel: 'Authority staff',
      changedAt: resolutionPhotos[0]?.uploadedAt || report.updatedAt,
      description: 'Post-repair evidence added to the public record.',
      isEvidenceOnly: true,
    });
  }

  if (items.length === 1 && resolutionPhotos.length === 0 && entries.length === 0) {
    return (
      <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
        No status updates have been recorded yet. The report was submitted on{' '}
        {formatDate(report.createdAt)}.
      </p>
    );
  }

  return (
    <ol className="relative border-l border-[#E2E8F0] dark:border-[#30414D] ml-2 space-y-5">
      {items.map((item) => {
        const showEvidence =
          resolutionPhotos.length > 0 &&
          (item.isResolved || item.isEvidenceOnly);
        const Icon = item.isResolved ? CheckCircle2 : FileText;
        const isResolved = Boolean(item.isResolved);
        return (
          <li key={item.key} className="ml-6 relative">
            <span
              className={`absolute -left-[2.1rem] top-0.5 w-5 h-5 rounded-full flex items-center justify-center border ${
                isResolved
                  ? 'bg-[#168C83] dark:bg-[#35B8A9] border-[#168C83] dark:border-[#35B8A9] text-white dark:text-[#101820]'
                  : 'bg-white dark:bg-[#192630] border-[#CBD5E1] dark:border-[#30414D] text-[#64748B] dark:text-[#A6B4BF]'
              }`}
              aria-hidden="true"
            >
              <Icon className="w-3 h-3" />
            </span>

            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                  {item.title}
                </h3>
                {item.previousStatus && (
                  <span className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                    from {item.previousStatus}
                  </span>
                )}
                {item.isResolved && (
                  <span className="px-2 py-0.5 rounded border text-[11px] font-semibold bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800">
                    Resolved
                  </span>
                )}
              </div>

              {item.description && (
                <p className="text-xs text-[#263746] dark:text-[#A6B4BF]">
                  {item.description}
                </p>
              )}
              {item.reason && (
                <p className="text-xs text-[#263746] dark:text-[#F2F6F8]">
                  {item.reason}
                </p>
              )}

              <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                {item.actorLabel}
                {item.changedAt ? ` · ${formatTimestamp(item.changedAt)}` : ''}
              </p>

              {showEvidence && <EvidenceGrid photos={resolutionPhotos} />}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
