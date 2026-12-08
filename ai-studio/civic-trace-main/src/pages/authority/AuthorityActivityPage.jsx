import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../../components/StateFeedback.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { authorityReportsApi } from '../../services/civicService.js';
import {
  formatActivityTimestamp,
  mapReportActivityFromApi,
  normalizePagedResponse,
} from '../../utils/reportApiMapping.js';

export function AuthorityActivityPage() {
  const { accessToken } = useAppState();

  const [entries, setEntries] = useState([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ count: 0, total_pages: 0, page: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  // Monotonic request id: only the most recent request may update state,
  // so out-of-order or post-unmount responses are ignored.
  const requestIdRef = useRef(0);

  const fetchActivity = useCallback(async () => {
    const requestId = (requestIdRef.current += 1);
    setIsLoading(true);
    setError(null);

    try {
      const data = await authorityReportsApi.activity(page, accessToken);
      if (requestId !== requestIdRef.current) return;
      const normalized = normalizePagedResponse(data, page);
      setEntries(normalized.results.map(mapReportActivityFromApi));
      setPagination({
        count: normalized.count,
        total_pages: normalized.total_pages,
        page: normalized.page,
      });
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      setError(err.message || 'Failed to load authority activity.');
      setEntries([]);
      setPagination({ count: 0, total_pages: 0, page });
    } finally {
      if (requestId === requestIdRef.current) setIsLoading(false);
    }
  }, [page, accessToken]);

  useEffect(() => {
    fetchActivity();
  }, [fetchActivity]);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
    };
  }, []);

  const handleRetry = () => {
    fetchActivity();
  };

  return (
    <DashboardLayout
      roleScope="authority"
      title="Officer activity & audit log"
      subtitle="Status transitions for reports assigned to your organization. This feed records status changes only."
    >
      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorBanner
          title="Unable to load authority activity"
          message={error}
          onRetry={handleRetry}
        />
      ) : entries.length === 0 ? (
        <EmptyState
          title="No status updates recorded yet"
          description="Status transitions for reports assigned to your organization will appear here. This audit stream records status changes only, not submissions, assignments, comments, or account activity."
        />
      ) : (
        <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg divide-y divide-[#E2E8F0] dark:divide-[#30414D]">
          {entries.map((entry, idx) => {
            const when = formatActivityTimestamp(entry.changedAt) || '—';
            return (
              <div
                key={`${entry.reportId}-${entry.changedAt}-${idx}`}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Link
                      to={`/authority/reports/${entry.reportId}`}
                      className="font-mono font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline"
                    >
                      {entry.reference}
                    </Link>
                    <span aria-hidden="true" className="text-[#64748B]">·</span>
                    <span className="inline-flex items-center gap-1.5">
                      <StatusBadge status={entry.previousStatus} />
                      <span aria-hidden="true" className="text-[#64748B]">→</span>
                      <StatusBadge status={entry.newStatus} />
                    </span>
                  </div>
                  <p className="text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]">
                    {entry.title}
                  </p>
                  {entry.reason ? (
                    <p className="text-sm text-[#263746] dark:text-[#A6B4BF]">{entry.reason}</p>
                  ) : null}
                  <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                    Actor: {entry.actorLabel}
                  </p>
                </div>
                <span className="text-xs text-[#64748B] dark:text-[#A6B4BF] tabular-nums shrink-0">
                  {when}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {!isLoading && !error && pagination.total_pages > 1 && (
        <div className="pt-2 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => setPage((prev) => Math.max(1, prev - 1))}
            disabled={page <= 1}
            className="px-4 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#192630] text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-40 disabled:cursor-not-allowed hover:border-[#168C83]"
          >
            Previous
          </button>
          <span className="text-xs text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
            Page {page} of {pagination.total_pages}
          </span>
          <button
            type="button"
            onClick={() => setPage((prev) => prev + 1)}
            disabled={page >= pagination.total_pages}
            className="px-4 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#192630] text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-40 disabled:cursor-not-allowed hover:border-[#168C83]"
          >
            Next
          </button>
        </div>
      )}
    </DashboardLayout>
  );
}