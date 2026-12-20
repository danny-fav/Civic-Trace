import { Link } from 'react-router-dom';
import { ArrowRight, MapPin, ThumbsUp } from 'lucide-react';
import { SafeImage } from './SafeImage.jsx';
import { StatusBadge } from './StatusBadge.jsx';

export function ReportCard({
  report,
  onToggleSupport,
  onLocate,
  active = false,
  showImage = true,
  compact = false,
}) {
  const supportDisabled = !onToggleSupport;

  const formattedDate = new Date(report.createdAt).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const coverUrl =
    report.resolutionEvidence?.[0]?.url || report.photos?.[0]?.url || '';

  return (
    <article
      aria-current={active ? 'true' : undefined}
      className={`bg-white dark:bg-[#192630] border rounded-lg overflow-hidden flex flex-col justify-between transition-colors ${
        active
          ? 'border-[#168C83] dark:border-[#35B8A9] ring-2 ring-[#168C83]/30 dark:ring-[#35B8A9]/30'
          : 'border-[#E2E8F0] dark:border-[#30414D] hover:border-[#CBD5E1] dark:hover:border-[#475E6E]'
      }`}
    >
      <div>
        {showImage && (
          <Link to={`/reports/${report.id}`} className="block relative h-44 w-full overflow-hidden">
            <SafeImage
              src={coverUrl}
              alt={report.title}
              fallbackLabel={report.category}
              className="w-full h-full object-cover"
            />
          </Link>
        )}

        <div className={compact ? 'p-4 space-y-2.5' : 'p-5 space-y-3'}>
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs text-[#64748B] dark:text-[#A6B4BF] min-w-0 flex-wrap">
              <span className="font-mono font-medium text-[#102A43] dark:text-[#F2F6F8] whitespace-nowrap shrink-0">
                {report.reference}
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[160px]">{report.category}</span>
            </div>
            <StatusBadge status={report.status} />
          </div>

          <h3 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8] leading-snug line-clamp-2">
            <Link
              to={`/reports/${report.id}`}
              className="hover:text-[#168C83] dark:hover:text-[#35B8A9] transition-colors"
            >
              {report.title}
            </Link>
          </h3>

          {!compact && (
            <p className="text-sm text-[#263746] dark:text-[#A6B4BF] line-clamp-2 leading-relaxed">
              {report.description}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B] dark:text-[#A6B4BF]">
            <span className="inline-flex items-center gap-1 min-w-0">
              <MapPin className="w-3.5 h-3.5 text-[#168C83] dark:text-[#35B8A9] shrink-0" aria-hidden="true" />
              <span className="truncate">
                {report.lga}, {report.state}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formattedDate}</span>
          </div>
        </div>
      </div>

      <div className="px-5 py-3 border-t border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8]/60 dark:bg-[#101820]/50 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onToggleSupport?.(report.id)}
          disabled={supportDisabled}
          title={supportDisabled ? 'Support is not yet available' : undefined}
          aria-pressed={report.supportedByMe}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-medium tabular-nums transition-colors ${
            supportDisabled
              ? 'border-[#CBD5E1] dark:border-[#30414D] text-[#94A3B8] dark:text-[#64748B] cursor-not-allowed opacity-60'
              : report.supportedByMe
                ? 'border-[#168C83] bg-[#168C83]/10 text-[#168C83] dark:border-[#35B8A9] dark:bg-[#35B8A9]/15 dark:text-[#35B8A9]'
                : 'border-[#CBD5E1] dark:border-[#30414D] text-[#263746] dark:text-[#A6B4BF] hover:border-[#168C83] dark:hover:border-[#35B8A9]'
          }`}
        >
          <ThumbsUp className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{report.supporters}</span>
          <span>{report.supportedByMe ? 'Supported' : 'Support'}</span>
        </button>

        <div className="flex items-center gap-2">
          {onLocate && (
            <button
              type="button"
              onClick={() => onLocate(report)}
              aria-label={`Show ${report.title} on the map`}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#CBD5E1] dark:border-[#30414D] text-xs font-medium text-[#168C83] dark:text-[#35B8A9] hover:border-[#168C83] dark:hover:border-[#35B8A9]"
            >
              <MapPin className="w-3 h-3" aria-hidden="true" />
              <span>Map</span>
            </button>
          )}
          <Link
            to={`/reports/${report.id}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline whitespace-nowrap"
          >
            <span>View details</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  );
}
