import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Search, ThumbsUp } from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { SlaBadge } from '../../components/SlaBadge.jsx';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../../components/StateFeedback.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { authorityReportsApi, categoriesApi } from '../../services/civicService.js';
import { mapCategoryFromApi, mapReportFromApi } from '../../utils/reportApiMapping.js';
import { REPORT_STATUSES } from '../../utils/civicConstants.js';

// Backend Report.priority choices: Low, Normal, High, Critical.
const PRIORITY_OPTIONS = ['Critical', 'High', 'Normal', 'Low'];

export function AuthorityQueuePage() {
  const { accessToken } = useAppState();

  const [reports, setReports] = useState([]);
  const [categories, setCategories] = useState([]);
  const [pagination, setPagination] = useState({ count: 0, total_pages: 0, page: 1 });
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filters are applied client-side to the currently loaded page only.
  // The authority list endpoint has no server-side filtering, so this is
  // stated explicitly in the UI to avoid implying full-dataset coverage.
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');

  const lastRequestKey = useRef('');

  const fetchReports = useCallback(async () => {
    const requestKey = `page:${page}`;
    if (requestKey === lastRequestKey.current) return;
    lastRequestKey.current = requestKey;

    setIsLoading(true);
    setError(null);

    try {
      const data = await authorityReportsApi.list(page, accessToken);
      const results = Array.isArray(data.results) ? data.results.map(mapReportFromApi) : [];
      setReports(results);
      setPagination({
        count: data.count ?? 0,
        total_pages: data.total_pages ?? 0,
        page: data.page ?? page,
      });
    } catch (err) {
      setError(err.message || 'Failed to load authority reports.');
      setReports([]);
      setPagination({ count: 0, total_pages: 0, page });
    } finally {
      setIsLoading(false);
    }
  }, [page, accessToken]);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  const fetchCategories = useCallback(async () => {
    try {
      const data = await categoriesApi.list();
      setCategories(Array.isArray(data) ? data.map(mapCategoryFromApi) : []);
    } catch {
      setCategories([]);
    }
  }, []);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return reports.filter((r) => {
      if (statusFilter && r.status !== statusFilter) return false;
      if (categoryFilter && r.categorySlug !== categoryFilter) return false;
      if (priorityFilter && r.priority !== priorityFilter) return false;
      if (q) {
        const hay = `${r.reference} ${r.title} ${r.location} ${r.lga} ${r.state}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reports, query, statusFilter, categoryFilter, priorityFilter]);

  const hasFilters = Boolean(query || statusFilter || categoryFilter || priorityFilter);

  const resetFilters = () => {
    setQuery('');
    setStatusFilter('');
    setCategoryFilter('');
    setPriorityFilter('');
  };

  const handleRetry = () => {
    lastRequestKey.current = '';
    fetchReports();
  };

  return (
    <DashboardLayout
      roleScope="authority"
      title="Report queue"
      subtitle="Triage resident submissions, request clarification, update repair status, and upload closure proof."
    >
      {/* Filters */}
      <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-2">
            <Search
              className="w-4 h-4 text-[#64748B] dark:text-[#A6B4BF] absolute left-3 top-2.5"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search reference ID, street, or LGA..."
              aria-label="Search report queue"
              className="w-full pl-9 pr-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter queue by category"
            className="px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
          >
            <option value="">All categories</option>
            {categories.map((cat) => (
              <option key={cat.slug} value={cat.slug}>
                {cat.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter queue by status"
            className="px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
          >
            <option value="">All statuses</option>
            {REPORT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label="Filter queue by priority"
            className="px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
          >
            <option value="">All priorities</option>
            {PRIORITY_OPTIONS.map((pr) => (
              <option key={pr} value={pr}>
                {pr} priority
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] dark:text-[#A6B4BF]">
          <span className="tabular-nums">
            {pagination.count > 0
              ? hasFilters
                ? `Showing ${filtered.length} of ${reports.length} on this page`
                : `Showing ${reports.length} of ${pagination.count} assigned reports`
              : 'No assigned reports'}
          </span>
          <div className="flex items-center gap-3">
            {hasFilters && (
              <span className="text-[11px] italic">Filters apply to the current page only</span>
            )}
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-[#168C83] dark:text-[#35B8A9] font-semibold hover:underline"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Queue List */}
      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorBanner
          title="Unable to load authority reports"
          message={error}
          onRetry={handleRetry}
        />
      ) : reports.length === 0 ? (
        <EmptyState
          title="No assigned reports"
          description="Reports assigned to your organization will appear here once an administrator assigns them to your agency."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No reports match these queue filters"
          description="Clear or adjust your status, category, or priority filters."
          actionLabel="Reset queue filters"
          onAction={resetFilters}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((report) => (
            <article
              key={report.id}
              className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`px-2 py-0.5 rounded font-semibold uppercase ${
                      report.priority === 'High' || report.priority === 'Critical'
                        ? 'bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800'
                        : 'bg-[#F5F7F8] text-[#263746] border border-[#E2E8F0] dark:bg-[#101820] dark:text-[#A6B4BF] dark:border-[#30414D]'
                    }`}
                  >
                    {report.priority}
                  </span>
                  <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                    {report.reference}
                  </span>
                  <StatusBadge status={report.status} />
                  <SlaBadge report={report} />
                  <span className="text-[#64748B] dark:text-[#A6B4BF]">{report.category}</span>
                </div>

                <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                  <Link
                    to={`/authority/reports/${report.id}`}
                    className="hover:text-[#168C83] dark:hover:text-[#35B8A9]"
                  >
                    {report.title}
                  </Link>
                </h2>

                <p className="text-sm text-[#263746] dark:text-[#A6B4BF] line-clamp-1">
                  {report.description}
                </p>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#64748B] dark:text-[#A6B4BF]">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#168C83] dark:text-[#35B8A9]" />
                    {report.location}
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <ThumbsUp className="w-3.5 h-3.5" />
                    {report.supporters} supporters
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Link
                  to={`/reports/${report.id}`}
                  className="px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] text-xs font-medium text-[#263746] dark:text-[#A6B4BF] hover:text-[#102A43] dark:hover:text-[#F2F6F8] whitespace-nowrap"
                >
                  Public view
                </Link>
                <Link
                  to={`/authority/reports/${report.id}`}
                  className="px-4 py-2 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-xs font-semibold whitespace-nowrap"
                >
                  Open workspace
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Pagination */}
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