import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MapPin, PlusCircle, Search, ThumbsUp } from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { SafeImage } from '../../components/SafeImage.jsx';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../../components/StateFeedback.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { reportsApi } from '../../services/civicService.js';
import { mapReportFromApi } from '../../utils/reportApiMapping.js';

export function ResidentReportsPage() {
  const { currentUser, accessToken, toggleSupportReport } = useAppState();
  const navigate = useNavigate();

  const [page, setPage] = useState(1);
  const [tab, setTab] = useState('all');
  const [query, setQuery] = useState('');

  const [reports, setReports] = useState([]);
  const [pagination, setPagination] = useState({
    count: 0,
    total_pages: 0,
    page: 1,
    page_size: 20,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchReports = useCallback(async () => {
    if (!accessToken) {
      setIsLoading(false);
      setError(null);
      setReports([]);
      setPagination({ count: 0, total_pages: 0, page: 1, page_size: 20 });
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const data = await reportsApi.mine({ page }, accessToken);
      const results = Array.isArray(data?.results)
        ? data.results.map(mapReportFromApi)
        : [];
      setReports(results);
      setPagination({
        count: Number.isFinite(data?.count) ? data.count : results.length,
        total_pages: Number.isFinite(data?.total_pages)
          ? data.total_pages
          : 0,
        page: Number.isFinite(data?.page) ? data.page : page,
        page_size: Number.isFinite(data?.page_size) ? data.page_size : 20,
      });
    } catch (err) {
      setReports([]);
      setError(err.message || 'Unable to load your reports.');
      setPagination({ count: 0, total_pages: 0, page: 1, page_size: 20 });
    } finally {
      setIsLoading(false);
    }
  }, [accessToken, page]);

  useEffect(() => {
    setPage(1);
  }, [accessToken]);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  const myReports = reports;
  const supportedReports = useMemo(
    () => reports.filter((r) => r.supportedByMe),
    [reports]
  );

  const visibleReports = useMemo(() => {
    const base =
      tab === 'supported'
        ? supportedReports
        : tab === 'review'
        ? myReports.filter((r) =>
            ['Submitted', 'Under Review', 'Needs Information'].includes(r.status)
          )
        : tab === 'progress'
        ? myReports.filter((r) => ['Accepted', 'In Progress'].includes(r.status))
        : tab === 'resolved'
        ? myReports.filter((r) => r.status === 'Resolved')
        : myReports;

    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.reference.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
    );
  }, [tab, query, myReports, supportedReports]);

  const tabs = [
    { id: 'all', label: `All (${myReports.length})` },
    {
      id: 'review',
      label: `Submitted & Review (${
        myReports.filter((r) =>
          ['Submitted', 'Under Review', 'Needs Information'].includes(r.status)
        ).length
      })`,
    },
    {
      id: 'progress',
      label: `In Progress (${
        myReports.filter((r) => ['Accepted', 'In Progress'].includes(r.status))
          .length
      })`,
    },
    { id: 'resolved', label: `Resolved (${myReports.filter((r) => r.status === 'Resolved').length})` },
    { id: 'supported', label: `Supported (${supportedReports.length})` },
  ];

  const handleRetry = () => {
    fetchReports();
  };

  const goToPage = (next) => {
    setPage((prev) => Math.max(1, Math.min(next, pagination.total_pages || 1)));
  };

  return (
    <DashboardLayout
      roleScope="resident"
      title="My reports"
      subtitle="Review every submission you filed or supported, along with authority updates."
    >
      {/* Controls */}
      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorBanner
          title="Unable to load your reports"
          message={error}
          onRetry={handleRetry}
        />
      ) : (
        <>
          <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search
                  className="w-4 h-4 text-[#64748B] dark:text-[#A6B4BF] absolute left-3 top-2.5"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search your reports by reference, street, or category..."
                  aria-label="Search my reports"
                  className="w-full pl-9 pr-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                />
              </div>

              <Link
                to="/reports/new"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold whitespace-nowrap"
              >
                <PlusCircle className="w-4 h-4" aria-hidden="true" />
                <span>Submit new report</span>
              </Link>
            </div>

            <div role="tablist" aria-label="Filter my reports by status" className="flex flex-wrap gap-2">
              {tabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  onClick={() => setTab(item.id)}
                  className={`px-3 py-1.5 rounded text-xs font-medium border transition-colors ${
                    tab === item.id
                      ? 'bg-[#102A43] text-white border-[#102A43] dark:bg-[#35B8A9] dark:text-[#101820] dark:border-[#35B8A9]'
                      : 'bg-[#F5F7F8] dark:bg-[#101820] text-[#263746] dark:text-[#A6B4BF] border-[#E2E8F0] dark:border-[#30414D] hover:border-[#168C83]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </section>

          {/* Report List */}
          {visibleReports.length === 0 ? (
            <EmptyState
              title="No reports in this view"
              description={
                myReports.length === 0
                  ? "You haven't submitted any reports yet. File your first infrastructure report to get started."
                  : 'Try selecting another status filter or submit a new infrastructure report.'
              }
              actionLabel="Report an issue"
              onAction={() => navigate('/reports/new')}
            />
          ) : (
            <div className="space-y-3">
              {visibleReports.map((report) => (
                <article
                  key={report.id}
                  className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-4 min-w-0">
                    <div className="w-20 h-16 rounded overflow-hidden border border-[#E2E8F0] dark:border-[#30414D] shrink-0 hidden sm:block">
                      <SafeImage
                        src={report.photos?.[0]?.url || ''}
                        alt={report.title}
                        fallbackLabel={report.category}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                          {report.reference}
                        </span>
                        <StatusBadge status={report.status} />
                        <span className="text-[#64748B] dark:text-[#A6B4BF]">{report.category}</span>
                      </div>
                      <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                        <Link
                          to={`/reports/${report.id}`}
                          className="hover:text-[#168C83] dark:hover:text-[#35B8A9]"
                        >
                          {report.title}
                        </Link>
                      </h2>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#64748B] dark:text-[#A6B4BF]">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#168C83] dark:text-[#35B8A9]" />
                          {report.location} ({report.lga})
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <ThumbsUp className="w-3.5 h-3.5" />
                          {report.supporters} supporters
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const result = await toggleSupportReport(report.id);
                          if (result) {
                            setReports((prev) =>
                              prev.map((r) => {
                                if (r.id === report.id) {
                                  return {
                                    ...r,
                                    supportedByMe: result.supported,
                                    supporters: result.supporters_count,
                                  };
                                }
                                return r;
                              })
                            );
                          }
                        } catch {
                          // Failure does not falsely change support state.
                        }
                      }}
                      className={`px-2 py-0.5 rounded border text-[11px] font-medium tabular-nums ${
                        report.supportedByMe
                          ? 'border-[#168C83] text-[#168C83] dark:border-[#35B8A9] dark:text-[#35B8A9]'
                          : 'border-[#CBD5E1] dark:border-[#30414D] text-[#263746] dark:text-[#A6B4BF]'
                      }`}
                    >
                      {report.supporters} {report.supportedByMe ? 'Supported' : 'Support'}
                    </button>
                    {report.status === 'Submitted' && (
                      <Link
                        to={`/reports/${report.id}/edit`}
                        className="px-3 py-0.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-[11px] font-semibold text-[#102A43] dark:text-[#F2F6F8] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] whitespace-nowrap"
                      >
                        Edit
                      </Link>
                    )}
                  </div>
                </article>
              ))}

              {pagination.total_pages > 1 && (
                <div className="pt-4 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => goToPage(page - 1)}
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
                    onClick={() => goToPage(page + 1)}
                    disabled={page >= pagination.total_pages}
                    className="px-4 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#192630] text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-40 disabled:cursor-not-allowed hover:border-[#168C83]"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </DashboardLayout>
  );
}
