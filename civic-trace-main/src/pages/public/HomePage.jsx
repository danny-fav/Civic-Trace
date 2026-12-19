import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  FilePlus2,
  MapPin,
  Search,
  ShieldCheck,
  ThumbsUp,
} from 'lucide-react';
import { reportsApi, categoriesApi } from '../../services/civicService.js';
import { mapReportFromApi, mapCategoryFromApi } from '../../utils/reportApiMapping.js';
import { buildExploreSearchUrl } from '../../utils/reportLogic.js';
import { ReportCard } from '../../components/ReportCard.jsx';
import { SafeImage } from '../../components/SafeImage.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { LoadingSkeleton, ErrorBanner } from '../../components/StateFeedback.jsx';
import { buildPageSeo } from '../../utils/seo.js';
import { useDocumentSeo } from '../../hooks/useDocumentSeo.js';

const HOME_SEO = buildPageSeo({
  title: 'CivicTrace — Your community. Your voice. Visible change.',
  description:
    'Report community and infrastructure problems across Nigeria, support existing reports, and track transparent authority progress.',
  path: '/',
});

export function HomePage() {
  useDocumentSeo(HOME_SEO);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [categories, setCategories] = useState([]);
  const [backendReports, setBackendReports] = useState([]);
  const [reportsLoading, setReportsLoading] = useState(true);
  const [reportsError, setReportsError] = useState(null);
  const [stats, setStats] = useState({ totalReports: 0, resolvedReports: 0, statsLoading: true });
  const navigate = useNavigate();

  const fetchRecentReports = useCallback(async () => {
    setReportsLoading(true);
    setReportsError(null);
    try {
      const data = await reportsApi.list({});
      const results = Array.isArray(data.results) ? data.results.map(mapReportFromApi) : [];
      setBackendReports(results.slice(0, 4));
    } catch (err) {
      setReportsError(err.message || 'Failed to load recent reports.');
      setBackendReports([]);
    } finally {
      setReportsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRecentReports();
  }, [fetchRecentReports]);

  const fetchStats = useCallback(async () => {
    setStats((prev) => ({ ...prev, statsLoading: true }));
    try {
      const [totalRes, resolvedRes] = await Promise.all([
        reportsApi.list({ page_size: 1 }),
        reportsApi.list({ status: 'Resolved', page_size: 1 }),
      ]);
      setStats({
        totalReports: Number.isFinite(totalRes?.count) ? totalRes.count : 0,
        resolvedReports: Number.isFinite(resolvedRes?.count) ? resolvedRes.count : 0,
        statsLoading: false,
      });
    } catch {
      setStats({ totalReports: 0, resolvedReports: 0, statsLoading: false });
    }
  }, []);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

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

  const featuredReport = backendReports[0];
  const recentReports = backendReports.slice(0, 4);

  const handleSearch = (e) => {
    e.preventDefault();
    navigate(buildExploreSearchUrl(searchQuery, selectedCategory));
  };

  const steps = [
    {
      num: '01',
      title: 'Report a community problem',
      description:
        'Describe the infrastructure issue, pin the street or LGA location, and attach supporting photographs.',
    },
    {
      num: '02',
      title: 'The report is reviewed',
      description:
        'Verified community support builds visibility while the responsible agency reviews and validates the submission.',
    },
    {
      num: '03',
      title: 'Follow progress',
      description:
        'Track status transitions from Submitted and Under Review through Accepted and In Progress.',
    },
    {
      num: '04',
      title: 'See the outcome',
      description:
        'Review official progress notes and before-and-after resolution evidence once work is completed.',
    },
  ];

  return (
    <div className="space-y-14 pb-8">
      {/* Hero Section */}
      <section className="bg-white dark:bg-[#192630] border-b border-[#E2E8F0] dark:border-[#30414D]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            {/* Left Copy & Search */}
            <div className="lg:col-span-7 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#168C83] dark:text-[#35B8A9]">
                  Nigeria Public Infrastructure Registry
                </p>
                <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold text-[#102A43] dark:text-[#F2F6F8] leading-[1.15] tracking-tight text-balance max-w-2xl">
                  Your community. Your voice. Visible change.
                </h1>
                <p className="text-base sm:text-lg text-[#263746] dark:text-[#A6B4BF] max-w-xl leading-relaxed">
                  Report roads, drainage, electricity, water, and public facility problems in your
                  neighbourhood, support reports raised by neighbours, and follow how responsible
                  agencies respond.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link
                    to="/reports/new"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:hover:bg-[#2aa395] text-white dark:text-[#101820] text-sm font-semibold transition-colors"
                  >
                    <FilePlus2 className="w-4 h-4" aria-hidden="true" />
                    <span>Report an issue</span>
                  </Link>
                  <Link
                    to="/reports"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] hover:border-[#102A43] dark:hover:border-[#35B8A9] text-[#102A43] dark:text-[#F2F6F8] text-sm font-semibold transition-colors"
                  >
                    <span>Explore reports</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </Link>
                </div>
              </div>

              {/* Search Bar */}
              <form
                onSubmit={handleSearch}
                className="bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-2 flex flex-col sm:flex-row gap-2"
              >
                <div className="sm:w-48">
                  <label htmlFor="home-category" className="sr-only">
                    Filter by category
                  </label>
                  <select
                    id="home-category"
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="w-full h-10 px-3 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#192630] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                  >
                    <option value="">All categories</option>
                    {categories.map((cat) => (
                      <option key={cat.slug} value={cat.slug}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="relative flex-1">
                  <label htmlFor="home-search" className="sr-only">
                    Search reports by keyword or location
                  </label>
                  <Search
                    className="w-4 h-4 text-[#64748B] dark:text-[#A6B4BF] absolute left-3 top-3"
                    aria-hidden="true"
                  />
                  <input
                    id="home-search"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by keyword, street, LGA, or state (e.g. Lekki, Yaba, Abuja)..."
                    className="w-full h-10 pl-9 pr-3 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#192630] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                  />
                </div>
                <button
                  type="submit"
                  className="h-10 px-5 rounded bg-[#102A43] hover:bg-[#1B3B5D] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold whitespace-nowrap transition-colors"
                >
                  Search
                </button>
              </form>
            </div>

            {/* Right Column: Active Public Report Preview */}
            <div className="lg:col-span-5">
              {reportsLoading ? (
                <div className="h-full bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg overflow-hidden">
                  <div className="h-48 w-full bg-[#E2E8F0] dark:bg-[#30414D] animate-pulse" />
                  <div className="p-4 space-y-2">
                    <div className="h-4 w-3/4 bg-[#E2E8F0] dark:bg-[#30414D] rounded animate-pulse" />
                    <div className="h-3 w-1/2 bg-[#E2E8F0] dark:bg-[#30414D] rounded animate-pulse" />
                  </div>
                </div>
              ) : reportsError ? (
                <div className="h-full bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-4 flex flex-col items-center justify-center text-center gap-3">
                  <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
                    Recent reports unavailable
                  </p>
                  <button
                    type="button"
                    onClick={fetchRecentReports}
                    className="px-4 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-xs font-semibold text-[#102A43] dark:text-[#F2F6F8] hover:border-[#168C83]"
                  >
                    Try again
                  </button>
                </div>
              ) : featuredReport ? (
                <div className="h-full bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg overflow-hidden flex flex-col justify-between">
                  <div>
                    <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-[#30414D] bg-white dark:bg-[#192630] flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                        Featured Public Case ·{' '}
                        <span className="font-mono">{featuredReport.reference}</span>
                      </span>
                      <StatusBadge status={featuredReport.status} />
                    </div>
                    <div className="h-48 w-full overflow-hidden">
                      <SafeImage
                        src={featuredReport.photos?.[0]?.url}
                        alt={featuredReport.title}
                        fallbackLabel={featuredReport.category}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-4 space-y-2">
                      <div className="flex items-center gap-2 text-xs text-[#64748B] dark:text-[#A6B4BF]">
                        <MapPin className="w-3.5 h-3.5 text-[#168C83] dark:text-[#35B8A9]" />
                        <span>
                          {featuredReport.lga}, {featuredReport.state}
                        </span>
                      </div>
                      <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8] leading-snug">
                        {featuredReport.title}
                      </h2>
                      <p className="text-xs text-[#263746] dark:text-[#A6B4BF] line-clamp-2">
                        {featuredReport.description}
                      </p>
                    </div>
                  </div>
                  <div className="px-4 py-3 border-t border-[#E2E8F0] dark:border-[#30414D] bg-white dark:bg-[#192630] flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 text-[#263746] dark:text-[#A6B4BF] tabular-nums">
                      <ThumbsUp className="w-3.5 h-3.5 text-[#168C83] dark:text-[#35B8A9]" />
                      {featuredReport.supporters} residents supported
                    </span>
                    <Link
                      to={`/reports/${featuredReport.id}`}
                      className="font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline inline-flex items-center gap-1"
                    >
                      <span>View timeline</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {/* Community Overview */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-4">
          <div>
            <h2 className="text-xl font-semibold text-[#102A43] dark:text-[#F2F6F8]">
              Community overview
            </h2>
            <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
              Live statistics from the public report registry.
            </p>
          </div>
          {stats.statsLoading ? (
            <span className="text-xs font-medium text-[#64748B] dark:text-[#A6B4BF] animate-pulse">
              Loading…
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5">
            <span className="text-xs font-medium text-[#64748B] dark:text-[#A6B4BF]">
              Public reports logged
            </span>
            <p className="mt-2 text-2xl font-bold text-[#102A43] dark:text-[#F2F6F8] tabular-nums tracking-tight">
              {stats.totalReports}
            </p>
          </div>
          <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5">
            <span className="text-xs font-medium text-[#64748B] dark:text-[#A6B4BF]">
              Resolved with evidence
            </span>
            <p className="mt-2 text-2xl font-bold text-[#168C83] dark:text-[#35B8A9] tabular-nums tracking-tight">
              {stats.resolvedReports}
            </p>
          </div>
          <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5">
            <span className="text-xs font-medium text-[#64748B] dark:text-[#A6B4BF]">
              Community endorsements
            </span>
            <p className="mt-2 text-2xl font-bold text-[#102A43] dark:text-[#F2F6F8] tabular-nums tracking-tight">
              —
            </p>
          </div>
          <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5">
            <span className="text-xs font-medium text-[#64748B] dark:text-[#A6B4BF]">
              Approved authorities
            </span>
            <p className="mt-2 text-2xl font-bold text-[#102A43] dark:text-[#F2F6F8] tabular-nums tracking-tight">
              —
            </p>
          </div>
        </div>
      </section>

      {/* Recent Reports */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
          <div>
            <h2 className="text-xl font-semibold text-[#102A43] dark:text-[#F2F6F8]">
              Recent public reports
            </h2>
            <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
              Latest community issues submitted across Nigerian wards and local governments.
            </p>
          </div>
          <Link
            to="/reports"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline"
          >
            <span>Browse all reports</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        {reportsLoading ? (
          <LoadingSkeleton rows={4} />
        ) : reportsError ? (
          <ErrorBanner
            title="Unable to load recent reports"
            message={reportsError}
            onRetry={fetchRecentReports}
          />
        ) : recentReports.length === 0 ? (
          <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 text-center">
            <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
              No public reports have been submitted yet.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {recentReports.map((report) => (
              <ReportCard
                key={report.id}
                report={report}
                compact
              />
            ))}
          </div>
        )}
      </section>

      {/* How It Works */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 sm:p-8">
          <div className="max-w-2xl mb-6">
            <h2 className="text-xl font-semibold text-[#102A43] dark:text-[#F2F6F8]">
              How CivicTrace works
            </h2>
            <p className="mt-1 text-sm text-[#64748B] dark:text-[#A6B4BF]">
              A transparent four-stage path from resident submission to documented resolution.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {steps.map((step) => (
              <div
                key={step.num}
                className="p-4 rounded bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D] space-y-2"
              >
                <span className="inline-block font-mono text-xs font-bold text-[#168C83] dark:text-[#35B8A9]">
                  {step.num}
                </span>
                <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                  {step.title}
                </h3>
                <p className="text-xs text-[#263746] dark:text-[#A6B4BF] leading-relaxed">
                  {step.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Resident Call to Action */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-[#102A43] dark:bg-[#192630] border border-[#102A43] dark:border-[#30414D] rounded-lg p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6 text-white">
          <div className="space-y-2 max-w-xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#35B8A9]">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Public accountability prototype</span>
            </div>
            <h2 className="text-xl font-semibold text-white">
              Spotted an infrastructure problem in your neighbourhood?
            </h2>
            <p className="text-sm text-slate-300">
              Create a resident report with location details and photos, or sign in to explore the
              resident, authority, and administrator workflows.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link
              to="/reports/new"
              className="px-4 py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] text-white text-sm font-semibold transition-colors"
            >
              Report an issue
            </Link>
            <Link
              to="/login"
              className="px-4 py-2.5 rounded border border-slate-500 hover:border-white text-white text-sm font-medium transition-colors"
            >
              Sign in
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
