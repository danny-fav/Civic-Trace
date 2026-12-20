import { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  MapPin,
  PlusCircle,
  ThumbsUp,
  Wrench,
} from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { SafeImage } from '../../components/SafeImage.jsx';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../../components/StateFeedback.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { BRAND_ASSETS } from '../../data/brandAssets.js';
import { reportsApi } from '../../services/civicService.js';
import { mapReportFromApi } from '../../utils/reportApiMapping.js';

export function ResidentDashboardPage() {
  const {
    currentUser,
    accessToken,
    toggleSupportReport,
  } = useAppState();
  const navigate = useNavigate();

  const activeUser = currentUser?.role === 'resident' ? currentUser : null;

  const [minePage, setMinePage] = useState(1);
  const [mineReports, setMineReports] = useState([]);
  const [minePagination, setMinePagination] = useState({
    count: 0,
    total_pages: 0,
    page: 1,
    page_size: 20,
  });
  const [wardReports, setWardReports] = useState([]);
  const [wardActiveCount, setWardActiveCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [mineError, setMineError] = useState(null);

  const firstName = activeUser?.name ? activeUser.name.split(' ')[0] : '';

  const loadReports = useCallback(async () => {
    if (!accessToken || !activeUser) {
      setIsLoading(false);
      setMineReports([]);
      setMinePagination({ count: 0, total_pages: 0, page: 1, page_size: 20 });
      setWardReports([]);
      setWardActiveCount(0);
      setMineError(null);
      return;
    }

    setIsLoading(true);
    setMineError(null);

    try {
      const [mineRes, wardRes] = await Promise.allSettled([
        reportsApi.mine({ page: minePage }, accessToken),
        reportsApi.list({ state: activeUser.state }),
      ]);

      if (mineRes.status === 'fulfilled') {
        const data = mineRes.value;
        const results = Array.isArray(data?.results)
          ? data.results.map(mapReportFromApi)
          : [];
        setMineReports(results);
        setMinePagination({
          count: Number.isFinite(data?.count) ? data.count : results.length,
          total_pages: Number.isFinite(data?.total_pages)
            ? data.total_pages
            : 0,
          page: Number.isFinite(data?.page) ? data.page : minePage,
          page_size: Number.isFinite(data?.page_size)
            ? data.page_size
            : 20,
        });
      } else {
        setMineError(
          mineRes.reason?.message || 'Unable to load your reports.'
        );
        setMineReports([]);
        setMinePagination({ count: 0, total_pages: 0, page: 1, page_size: 20 });
      }

      if (wardRes.status === 'fulfilled') {
        const ward = Array.isArray(wardRes.value?.results)
          ? wardRes.value.results.map(mapReportFromApi)
          : [];
        const active = ward.filter((r) => r.status !== 'Resolved');
        setWardReports(active.slice(0, 3));
        setWardActiveCount(active.length);
      } else {
        setWardReports([]);
        setWardActiveCount(0);
      }
    } finally {
      setIsLoading(false);
    }
  }, [accessToken, activeUser, minePage]);

  useEffect(() => {
    setMinePage(1);
  }, [accessToken, activeUser]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const total = mineReports.length;
  const underReview = mineReports.filter(
    (r) =>
      r.status === 'Under Review' ||
      r.status === 'Submitted' ||
      r.status === 'Needs Information'
  ).length;
  const inProgress = mineReports.filter(
    (r) => r.status === 'In Progress' || r.status === 'Accepted'
  ).length;
  const resolved = mineReports.filter((r) => r.status === 'Resolved').length;

  const metricCards = [
    {
      label: 'Total reports',
      value: total,
      note: 'Submitted by you',
      icon: ClipboardList,
    },
    {
      label: 'Under review',
      value: underReview,
      note: 'Triage & clarification',
      icon: Clock,
    },
    {
      label: 'In progress',
      value: inProgress,
      note: 'Accepted or dispatched',
      icon: Wrench,
    },
    {
      label: 'Resolved',
      value: resolved,
      note: 'Verified closure proof',
      icon: CheckCircle2,
    },
  ];

  const myReports = mineReports.slice(0, 4);
  const locationLabel = activeUser
    ? activeUser.ward || `${activeUser.lga}, ${activeUser.state}`
    : '';

  const handleRetry = () => {
    loadReports();
  };

  const goToPage = (next) => {
    setMinePage((prev) => Math.max(1, Math.min(next, minePagination.total_pages || 1)));
  };

  return (
    <DashboardLayout roleScope="resident">
      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : mineError ? (
        <ErrorBanner
          title="Unable to load your reports"
          message={mineError}
          onRetry={handleRetry}
        />
      ) : (
        <>
          {/* Greeting Header */}
          <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              {locationLabel && (
                <p className="text-xs font-semibold uppercase tracking-wider text-[#168C83] dark:text-[#35B8A9]">
                  {locationLabel}
                </p>
              )}
              <h1 className="text-2xl font-semibold text-[#102A43] dark:text-[#F2F6F8] tracking-tight">
                Good morning, {firstName || 'Resident'}
              </h1>
              <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
                Track your submitted community issues, review agency responses, and support nearby repairs.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Link
                to="/reports"
                className="px-4 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] text-sm font-medium text-[#102A43] dark:text-[#F2F6F8] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] transition-colors"
              >
                Explore ward reports
              </Link>
              <Link
                to="/reports/new"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold transition-colors"
              >
                <PlusCircle className="w-4 h-4" aria-hidden="true" />
                <span>Report an issue</span>
              </Link>
            </div>
          </section>

          {/* 4 Summary Metric Cards */}
          <section aria-label="Resident report metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {metricCards.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs font-medium text-[#64748B] dark:text-[#A6B4BF]">
                    <span>{item.label}</span>
                    <Icon className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9]" aria-hidden="true" />
                  </div>
                  <p className="text-3xl font-bold text-[#102A43] dark:text-[#F2F6F8] tabular-nums">
                    {String(item.value).padStart(2, '0')}
                  </p>
                  <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">{item.note}</p>
                </div>
              );
            })}
          </section>

          {/* Main Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 8 columns: My recent reports & Ward map */}
            <div className="lg:col-span-8 space-y-6">
              <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                      My recent reports
                    </h2>
                    <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                      Latest status changes and agency notes on your submissions
                    </p>
                  </div>
                  <Link
                    to="/dashboard/reports"
                    className="text-xs font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <span>View all</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>

                {myReports.length === 0 ? (
                  <EmptyState
                    title="No reports filed yet"
                    description="Document a road hazard, drainage blockage, or streetlighting outage in your neighbourhood."
                    actionLabel="Submit first report"
                    onAction={() => navigate('/reports/new')}
                  />
                ) : (
                  <div className="divide-y divide-[#E2E8F0] dark:divide-[#30414D]">
                    {myReports.map((report) => (
                      <div
                        key={report.id}
                        className="py-4 first:pt-1 last:pb-1 space-y-3"
                      >
                        <div className="flex items-start gap-4">
                          <div className="w-20 h-16 rounded overflow-hidden border border-[#E2E8F0] dark:border-[#30414D] shrink-0 hidden sm:block">
                            <SafeImage
                              src={report.photos?.[0]?.url || ''}
                              alt={report.title}
                              fallbackLabel={report.category}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                                  {report.reference}
                                </span>
                                <StatusBadge status={report.status} />
                              </div>
                              <span className="text-xs text-[#64748B] dark:text-[#A6B4BF] tabular-nums inline-flex items-center gap-1">
                                <ThumbsUp className="w-3.5 h-3.5" aria-hidden="true" />
                                {report.supporters} supporters
                              </span>
                            </div>

                            <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                              <Link
                                to={`/reports/${report.id}`}
                                className="hover:text-[#168C83] dark:hover:text-[#35B8A9]"
                              >
                                {report.title}
                              </Link>
                            </h3>

                            <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                              {report.category} · {report.lga}, {report.state}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Ward Infrastructure Map */}
              <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                      Neighbourhood infrastructure map
                    </h2>
                    <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                      Active reports logged around {locationLabel}
                    </p>
                  </div>
                  <Link
                    to="/reports"
                    className="text-xs font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline"
                  >
                    Open directory
                  </Link>
                </div>
                <div className="h-52 rounded-lg overflow-hidden border border-[#E2E8F0] dark:border-[#30414D] relative">
                  <SafeImage
                    src={BRAND_ASSETS.maps.yaba}
                    alt="Yaba and Lagos Mainland neighbourhood report map"
                    fallbackLabel="Ward map"
                    className="w-full h-full object-cover"
                  />
                  {wardActiveCount > 0 && (
                    <div className="absolute bottom-3 left-3 right-3 sm:right-auto bg-[#102A43]/90 text-white px-3.5 py-2 rounded text-xs flex items-center gap-2">
                      <MapPin className="w-3.5 h-3.5 text-[#35B8A9] shrink-0" aria-hidden="true" />
                      <span>
                        {wardActiveCount} active issues tracked in {activeUser?.state}
                      </span>
                    </div>
                  )}
                </div>
              </section>
            </div>

            {/* Right 4 columns: Nearby reports */}
            <aside className="lg:col-span-4 space-y-6">
              <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-4">
                <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                  Nearby issues to support
                </h2>
                <div className="space-y-3">
                  {wardReports.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                          {item.reference}
                        </span>
                        <StatusBadge status={item.status} />
                      </div>
                      <Link
                        to={`/reports/${item.id}`}
                        className="block text-xs font-semibold text-[#102A43] dark:text-[#F2F6F8] hover:text-[#168C83] dark:hover:text-[#35B8A9]"
                      >
                        {item.title}
                      </Link>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                          {item.lga}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const result = await toggleSupportReport(item.id);
                              if (result) {
                                setWardReports((prev) =>
                                  prev.map((r) => {
                                    if (r.id === item.id) {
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
                            item.supportedByMe
                              ? 'border-[#168C83] text-[#168C83] dark:border-[#35B8A9] dark:text-[#35B8A9]'
                              : 'border-[#CBD5E1] dark:border-[#30414D] text-[#263746] dark:text-[#A6B4BF]'
                          }`}
                        >
                          {item.supporters} {item.supportedByMe ? 'Supported' : 'Support'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </aside>
          </div>
        </>
      )}
    </DashboardLayout>
  );
}


