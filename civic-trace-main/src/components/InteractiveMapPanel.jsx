import { useEffect, useMemo } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Layers,
  Loader2,
  MapPin,
  RotateCcw,
} from 'lucide-react';
import {
  formatCoordinates,
  getReportCoordinates,
  splitReportsByCoordinates,
} from '../utils/mapLogic.js';
import { ReportMapCanvas } from './ReportMapCanvas.jsx';
import { StatusBadge } from './StatusBadge.jsx';

const MAX_LIST_ITEMS = 50;

/**
 * Explore map panel: real Leaflet map with clustered markers, a selected
 * report summary, and an accessible report list fallback. The list works
 * without a pointer or map tiles and clearly marks reports without
 * coordinates (they stay selectable but are not plotted).
 */
export function InteractiveMapPanel({
  reports = [],
  activeReportId = null,
  onSelectReport,
  onOpenReport,
  focusRequest = null,
  heightClass = 'h-80',
  markersLoading = false,
  markersError = null,
  onRetryMarkers,
  markersTruncated = false,
  markersTotal = null,
}) {
  const safeReports = Array.isArray(reports) ? reports : [];

  const { plotted, missing } = useMemo(
    () => splitReportsByCoordinates(safeReports),
    [safeReports]
  );

  const activeReport = useMemo(
    () =>
      safeReports.find(
        (report) =>
          activeReportId != null && String(report.id) === String(activeReportId)
      ) || null,
    [safeReports, activeReportId]
  );

  const visibleReports = safeReports.slice(0, MAX_LIST_ITEMS);
  const hiddenCount = safeReports.length - visibleReports.length;

  // Keep the selected accessible list row in view when selection changes.
  useEffect(() => {
    if (activeReportId == null) return;
    const safeId = String(activeReportId).replace(/[^a-zA-Z0-9_-]/g, '');
    const row = document.getElementById(`map-report-row-${safeId}`);
    if (row && typeof row.scrollIntoView === 'function') {
      row.scrollIntoView({ block: 'nearest' });
    }
  }, [activeReportId]);

  return (
    <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers
            className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9]"
            aria-hidden="true"
          />
          <h2 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
            Civic Map View
          </h2>
        </div>
        <span className="text-xs text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
          {plotted.length} plotted
          {missing.length > 0 ? ` · ${missing.length} without coordinates` : ''}
        </span>
      </div>

      {markersError && (
        <div
          role="alert"
          className="rounded border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-3 flex items-start justify-between gap-3 text-xs text-red-800 dark:text-red-300"
        >
          <span className="flex items-start gap-2">
            <AlertCircle
              className="w-4 h-4 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>Unable to refresh map markers: {markersError}</span>
          </span>
          {onRetryMarkers && (
            <button
              type="button"
              onClick={onRetryMarkers}
              className="shrink-0 font-semibold underline inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              Retry
            </button>
          )}
        </div>
      )}

      <div className="relative">
        <ReportMapCanvas
          reports={safeReports}
          activeReportId={activeReportId}
          focusRequest={focusRequest}
          onSelectReport={onSelectReport}
          className={heightClass}
        />
        {markersLoading && (
          <div
            role="status"
            className="absolute top-2 right-2 z-[900] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-white/95 dark:bg-[#192630]/95 border border-[#E2E8F0] dark:border-[#30414D] text-xs font-medium text-[#102A43] dark:text-[#F2F6F8] shadow-sm"
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            <span>Updating map markers…</span>
          </div>
        )}
      </div>

      {plotted.length === 0 && (
        <p
          role="status"
          className="text-xs text-[#64748B] dark:text-[#A6B4BF] bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D] rounded p-3"
        >
          {safeReports.length === 0
            ? 'No reports match the current filters. Adjust or clear filters to plot markers.'
            : 'None of the matching reports have coordinates yet, so nothing can be plotted. They remain available in the list below.'}
        </p>
      )}

      {(markersTruncated || hiddenCount > 0) && (
        <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
          {markersTruncated && markersTotal != null
            ? `Showing the newest ${safeReports.length} of ${markersTotal} mapped reports. Use list filters or zoom in to narrow results. `
            : ''}
          {hiddenCount > 0
            ? `List below shows the first ${MAX_LIST_ITEMS} of ${safeReports.length} reports; use the paginated list for the rest.`
            : ''}
        </p>
      )}

      {activeReport && (
        <div
          aria-live="polite"
          className="rounded-lg border border-[#168C83] dark:border-[#35B8A9] bg-[#168C83]/5 dark:bg-[#35B8A9]/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] font-semibold text-[#64748B] dark:text-[#A6B4BF]">
                {activeReport.reference}
              </span>
              <StatusBadge status={activeReport.status} />
            </div>
            <p className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] truncate">
              {activeReport.title}
            </p>
            <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                {activeReport.lga}, {activeReport.state}
              </span>
              {getReportCoordinates(activeReport) ? (
                <span className="font-mono tabular-nums">
                  {formatCoordinates(getReportCoordinates(activeReport))}
                </span>
              ) : (
                <span className="italic">No coordinates on file</span>
              )}
            </p>
          </div>
          {onOpenReport && (
            <button
              type="button"
              onClick={() => onOpenReport(activeReport)}
              className="shrink-0 px-3 py-2 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <span>View report</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Accessible map marker fallback list: keyboard and screen-reader friendly */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[#64748B] dark:text-[#A6B4BF]">
            Map report list
          </h3>
          <span className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
            {safeReports.length} report{safeReports.length === 1 ? '' : 's'}
          </span>
        </div>
        {visibleReports.length === 0 ? (
          <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
            No reports to list for the current filters.
          </p>
        ) : (
          <ul
            aria-label="Reports shown on the map"
            className="space-y-1.5 max-h-60 overflow-y-auto pr-1"
          >
            {visibleReports.map((report) => {
              const isActive =
                activeReportId != null &&
                String(activeReportId) === String(report.id);
              const coords = getReportCoordinates(report);
              const safeId = String(report.id).replace(/[^a-zA-Z0-9_-]/g, '');
              return (
                <li key={report.id}>
                  <button
                    id={`map-report-row-${safeId}`}
                    type="button"
                    data-report-id={report.id}
                    aria-pressed={isActive}
                    onClick={() => onSelectReport?.(report)}
                    className={`w-full text-left p-2.5 rounded border transition-colors flex items-start justify-between gap-2 ${
                      isActive
                        ? 'bg-[#168C83]/10 border-[#168C83] dark:bg-[#35B8A9]/15 dark:border-[#35B8A9]'
                        : 'bg-[#F5F7F8] dark:bg-[#101820] border-[#E2E8F0] dark:border-[#30414D] hover:border-[#CBD5E1] dark:hover:border-[#475E6E]'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-[#102A43] dark:text-[#F2F6F8] truncate">
                        {report.title}
                      </span>
                      <span className="block text-[11px] text-[#64748B] dark:text-[#A6B4BF] mt-0.5">
                        {report.lga}, {report.state}
                        {coords ? (
                          <span className="font-mono tabular-nums">
                            {' · '}
                            {formatCoordinates(coords)}
                          </span>
                        ) : (
                          <span className="italic"> · Not plotted (no coordinates)</span>
                        )}
                      </span>
                    </span>
                    <StatusBadge status={report.status} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
