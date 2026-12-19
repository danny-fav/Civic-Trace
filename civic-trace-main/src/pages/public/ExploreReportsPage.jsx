import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { List, Map as MapIcon, RotateCcw, Search } from 'lucide-react';
import { reportsApi, categoriesApi } from '../../services/civicService.js';
import { NIGERIAN_STATES, REPORT_STATUSES } from '../../utils/civicConstants.js';
import {
  mapReportFromApi,
  mapReportMarkerFromApi,
  mapCategoryFromApi,
  buildReportListParams,
  sortReportsClientSide,
} from '../../utils/reportApiMapping.js';
import {
  buildLocationFilterOptions,
  buildMapMarkersParams,
  getReportCoordinates,
  mapLocationsFromApi,
} from '../../utils/mapLogic.js';
import { ReportCard } from '../../components/ReportCard.jsx';
import { InteractiveMapPanel } from '../../components/InteractiveMapPanel.jsx';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../../components/StateFeedback.jsx';
import { buildPageSeo } from '../../utils/seo.js';
import { useDocumentSeo } from '../../hooks/useDocumentSeo.js';

const MAP_MARKER_LIMIT = 500;
const EXPLORE_SEO = buildPageSeo({
  title: 'Explore public reports',
  description:
    'Browse, filter, and map public civic infrastructure reports across Nigeria by category, status, state, and LGA.',
  path: '/reports',
});

export function ExploreReportsPage() {
  useDocumentSeo(EXPLORE_SEO);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [query, setQuery] = useState(searchParams.get('q') || searchParams.get('search') || '');
  const [category, setCategory] = useState(searchParams.get('category') || '');
  const [status, setStatus] = useState(searchParams.get('status') || '');
  const [stateFilter, setStateFilter] = useState(searchParams.get('state') || '');
  const [lgaFilter, setLgaFilter] = useState(searchParams.get('lga') || '');
  const [sortBy, setSortBy] = useState('recent');
  const [viewMode, setViewMode] = useState('split');
  const [page, setPage] = useState(1);

  const [reports, setReports] = useState([]);
  const [pagination, setPagination] = useState({ count: 0, total_pages: 0, page: 1, page_size: 20 });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  const [categories, setCategories] = useState([]);
  const [categoriesError, setCategoriesError] = useState(false);

  // Live State/LGA facets from visible backend reports.
  const [liveLocations, setLiveLocations] = useState([]);
  const [locationsLive, setLocationsLive] = useState(false);

  // Map markers come from the dedicated lightweight map endpoint so the map
  // is not limited to the current page of the list.
  const [mapReports, setMapReports] = useState([]);
  const [markersLoading, setMarkersLoading] = useState(false);
  const [markersError, setMarkersError] = useState(null);
  const [markersTruncated, setMarkersTruncated] = useState(false);
  const [markersTotal, setMarkersTotal] = useState(null);

  const [activeMapReportId, setActiveMapReportId] = useState(null);
  const [focusRequest, setFocusRequest] = useState(null);

  const abortRef = useRef(null);
  const markersAbortRef = useRef(null);
  const lastRequestKey = useRef('');
  const lastMarkersKey = useRef('');

  useEffect(() => {
    const qParam = searchParams.get('q') || searchParams.get('search') || '';
    setQuery(qParam);
    setCategory(searchParams.get('category') || '');
    setStatus(searchParams.get('status') || '');
    setStateFilter(searchParams.get('state') || '');
    setLgaFilter(searchParams.get('lga') || '');
  }, [searchParams]);

  const fetchCategories = useCallback(async () => {
    setCategoriesError(false);
    try {
      const data = await categoriesApi.list();
      setCategories(Array.isArray(data) ? data.map(mapCategoryFromApi) : []);
    } catch {
      setCategories([]);
      setCategoriesError(true);
    }
  }, []);

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  const fetchLocations = useCallback(async () => {
    try {
      const data = await reportsApi.locations();
      const mapped = mapLocationsFromApi(data);
      setLiveLocations(mapped);
      setLocationsLive(mapped.length > 0);
    } catch {
      // Graceful fallback: static supported states remain available and all
      // State/LGA selections are still sent to the backend as filters.
      setLiveLocations([]);
      setLocationsLive(false);
    }
  }, []);

  useEffect(() => {
    fetchLocations();
  }, [fetchLocations]);

  const locationOptions = useMemo(
    () => buildLocationFilterOptions(liveLocations, NIGERIAN_STATES, stateFilter),
    [liveLocations, stateFilter]
  );

  const selectedStateOption = useMemo(
    () => locationOptions.find((option) => option.name === stateFilter) || null,
    [locationOptions, stateFilter]
  );

  const lgaOptions = useMemo(() => {
    const lgas = selectedStateOption?.lgas || [];
    if (lgaFilter && !lgas.some((item) => item.name === lgaFilter)) {
      return [{ name: lgaFilter, count: null }, ...lgas];
    }
    return lgas;
  }, [selectedStateOption, lgaFilter]);

  const fetchReports = useCallback(async () => {
    const filters = {
      search: query,
      category,
      status,
      state: stateFilter,
      lga: lgaFilter,
      sortBy,
    };
    const params = buildReportListParams(filters, page);
    const requestKey = params.toString();

    // Deduplicate identical requests. A sort-only change does not alter the
    // request params (ordering is always -created_at; supported/urgent sorts
    // are applied client-side), so it must not abort an in-flight request or
    // reset loading - doing so previously left the page stuck in a loading
    // state when a sort change raced an active fetch.
    if (requestKey === lastRequestKey.current) {
      return;
    }
    lastRequestKey.current = requestKey;

    // A genuinely new request: cancel any in-flight one before starting.
    if (abortRef.current) {
      abortRef.current.abort();
    }

    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setError(null);

    try {
      const data = await reportsApi.list(
        Object.fromEntries(params.entries()),
      );
      if (controller.signal.aborted) return;

      const results = Array.isArray(data.results)
        ? data.results.map(mapReportFromApi)
        : [];
      setReports(results);
      setPagination({
        count: data.count ?? 0,
        total_pages: data.total_pages ?? 0,
        page: data.page ?? 1,
        page_size: data.page_size ?? 20,
      });
    } catch (err) {
      if (err.name === 'AbortError' || controller.signal.aborted) return;
      setError(err.message || 'Failed to load reports.');
      setReports([]);
      setPagination({ count: 0, total_pages: 0, page: 1, page_size: 20 });
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }, [query, category, status, stateFilter, lgaFilter, sortBy, page]);

  const fetchMapMarkers = useCallback(async () => {
    const params = buildMapMarkersParams(
      { search: query, category, status, state: stateFilter, lga: lgaFilter },
      { limit: MAP_MARKER_LIMIT }
    );
    const requestKey = new URLSearchParams(params).toString();
    if (requestKey === lastMarkersKey.current) {
      return;
    }
    lastMarkersKey.current = requestKey;

    if (markersAbortRef.current) {
      markersAbortRef.current.abort();
    }
    const controller = new AbortController();
    markersAbortRef.current = controller;

    setMarkersLoading(true);
    setMarkersError(null);
    try {
      const data = await reportsApi.mapMarkers(params);
      if (controller.signal.aborted) return;
      const markers = Array.isArray(data.markers)
        ? data.markers
            .map(mapReportMarkerFromApi)
            .filter((marker) => getReportCoordinates(marker))
        : [];
      setMapReports(markers);
      setMarkersTruncated(Boolean(data.truncated));
      setMarkersTotal(Number.isFinite(data.count) ? data.count : markers.length);
    } catch (err) {
      if (err.name === 'AbortError' || controller.signal.aborted) return;
      setMarkersError(err.message || 'Failed to load map markers.');
      setMapReports([]);
      setMarkersTruncated(false);
      setMarkersTotal(null);
    } finally {
      if (!controller.signal.aborted) {
        setMarkersLoading(false);
      }
    }
  }, [query, category, status, stateFilter, lgaFilter]);

  useEffect(() => {
    setPage(1);
  }, [query, category, status, stateFilter, lgaFilter]);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  useEffect(() => {
    if (viewMode === 'list') return;
    fetchMapMarkers();
  }, [fetchMapMarkers, viewMode]);

  const displayedReports = sortReportsClientSide(reports, sortBy);

  const handleRetryMarkers = () => {
    lastMarkersKey.current = '';
    fetchMapMarkers();
  };

  const handleReset = () => {
    setQuery('');
    setCategory('');
    setStatus('');
    setStateFilter('');
    setLgaFilter('');
    setSortBy('recent');
    setPage(1);
    setSearchParams({});
    lastRequestKey.current = '';
    lastMarkersKey.current = '';
    setError(null);
    setMarkersError(null);
    setActiveMapReportId(null);
  };

  const handleRetry = () => {
    lastRequestKey.current = '';
    fetchReports();
  };

  const handleStateFilterChange = (nextState) => {
    setStateFilter(nextState);
    setLgaFilter('');
  };

  const handleMapSelectReport = (report) => {
    setActiveMapReportId(report.id);
  };

  const handleLocateReport = (report) => {
    if (!getReportCoordinates(report)) return;
    setActiveMapReportId(report.id);
    setFocusRequest((previous) => ({
      id: report.id,
      nonce: (previous?.nonce || 0) + 1,
    }));
    if (viewMode === 'list') {
      setViewMode('split');
    }
    window.setTimeout(() => {
      const mapPanel = document.getElementById('explore-map-panel');
      if (mapPanel && typeof mapPanel.scrollIntoView === 'function') {
        mapPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }, 0);
  };

  const handleOpenMapReport = (report) => {
    navigate(`/reports/${report.id}`);
  };

  const hasResults = displayedReports.length > 0;
  const hasFilters = Boolean(query || category || status || stateFilter || lgaFilter);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[#E2E8F0] dark:border-[#30414D]">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#102A43] dark:text-[#F2F6F8] tracking-tight">
            Explore public reports
          </h1>
          <p className="mt-1 text-sm text-[#64748B] dark:text-[#A6B4BF]">
            Discover, filter, and support community infrastructure reports submitted across Nigeria.
          </p>
        </div>

        <div
          role="group"
          aria-label="Report view mode"
          className="inline-flex items-center p-1 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-white dark:bg-[#192630] self-start"
        >
          <button
            type="button"
            onClick={() => setViewMode('split')}
            aria-pressed={viewMode === 'split'}
            className={`px-3 py-1.5 rounded text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              viewMode === 'split'
                ? 'bg-[#102A43] text-white dark:bg-[#35B8A9] dark:text-[#101820]'
                : 'text-[#64748B] dark:text-[#A6B4BF] hover:text-[#102A43] dark:hover:text-[#F2F6F8]'
            }`}
          >
            <List className="w-3.5 h-3.5" aria-hidden="true" />
            <span>List &amp; Map</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            aria-pressed={viewMode === 'list'}
            className={`px-3 py-1.5 rounded text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              viewMode === 'list'
                ? 'bg-[#102A43] text-white dark:bg-[#35B8A9] dark:text-[#101820]'
                : 'text-[#64748B] dark:text-[#A6B4BF] hover:text-[#102A43] dark:hover:text-[#F2F6F8]'
            }`}
          >
            <span>List only</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('map')}
            aria-pressed={viewMode === 'map'}
            className={`px-3 py-1.5 rounded text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              viewMode === 'map'
                ? 'bg-[#102A43] text-white dark:bg-[#35B8A9] dark:text-[#101820]'
                : 'text-[#64748B] dark:text-[#A6B4BF] hover:text-[#102A43] dark:hover:text-[#F2F6F8]'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Map view</span>
          </button>
        </div>
      </div>

      <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <label htmlFor="explore-search" className="sr-only">
              Search reports
            </label>
            <Search
              className="w-4 h-4 text-[#64748B] dark:text-[#A6B4BF] absolute left-3 top-3"
              aria-hidden="true"
            />
            <input
              id="explore-search"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, reference ID, street, or LGA..."
              className="w-full h-10 pl-9 pr-3 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="explore-category" className="sr-only">
              Filter by category
            </label>
            <select
              id="explore-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              disabled={categoriesError}
              className="w-full h-10 px-3 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
            >
              <option value="">All categories</option>
              {categories.map((cat) => (
                <option key={cat.slug} value={cat.slug}>
                  {cat.name}
                </option>
              ))}
            </select>
            {categoriesError && (
              <button
                type="button"
                onClick={fetchCategories}
                className="mt-1 text-xs text-[#168C83] dark:text-[#35B8A9] hover:underline"
              >
                Retry loading categories
              </button>
            )}
          </div>

          <div className="md:col-span-2">
            <label htmlFor="explore-status" className="sr-only">
              Filter by status
            </label>
            <select
              id="explore-status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full h-10 px-3 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
            >
              <option value="">All statuses</option>
              {REPORT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="explore-state" className="sr-only">
              Filter by state
            </label>
            <select
              id="explore-state"
              value={stateFilter}
              onChange={(e) => handleStateFilterChange(e.target.value)}
              title={
                locationsLive
                  ? 'State options reflect visible reports'
                  : 'Live report locations unavailable; showing supported states'
              }
              className="w-full h-10 px-3 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
            >
              <option value="">All locations</option>
              {locationOptions.map((st) => (
                <option key={st.name} value={st.name}>
                  {st.name}
                  {Number.isFinite(st.count) ? ` (${st.count})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-1">
            <button
              type="button"
              onClick={handleReset}
              aria-label="Reset all filters"
              className="w-full h-10 px-3 rounded border border-[#CBD5E1] dark:border-[#30414D] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] text-xs font-semibold text-[#263746] dark:text-[#A6B4BF] inline-flex items-center justify-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="md:hidden lg:inline">Reset</span>
            </button>
          </div>
        </div>

        {stateFilter && lgaOptions.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1">
            <div className="md:col-span-3 md:col-start-4">
              <label htmlFor="explore-lga" className="sr-only">
                Filter by Local Government Area
              </label>
              <select
                id="explore-lga"
                value={lgaFilter}
                onChange={(e) => setLgaFilter(e.target.value)}
                className="w-full h-10 px-3 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
              >
                <option value="">All LGAs in {stateFilter}</option>
                {lgaOptions.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.name}
                    {Number.isFinite(item.count) ? ` (${item.count})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E8F0] dark:border-[#30414D] text-xs text-[#64748B] dark:text-[#A6B4BF]">
          <span className="tabular-nums">
            {pagination.count > 0 ? (
              <>
                Showing <strong className="text-[#102A43] dark:text-[#F2F6F8]">{displayedReports.length}</strong>{' '}
                of <strong className="text-[#102A43] dark:text-[#F2F6F8]">{pagination.count}</strong>{' '}
                matching reports
              </>
            ) : (
              '0 matching reports'
            )}
          </span>
          <div className="flex items-center gap-2">
            <label htmlFor="explore-sort" className="font-medium">
              Sort by:
            </label>
            <select
              id="explore-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="px-2 py-1 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-[#102A43] dark:text-[#F2F6F8]"
            >
              <option value="recent">Most recent</option>
              <option value="supported">Most supported</option>
              <option value="urgent">Highest priority</option>
            </select>
          </div>
        </div>
      </div>

      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorBanner
          title="Unable to load reports"
          message={error}
          onRetry={handleRetry}
        />
      ) : !hasResults ? (
        <EmptyState
          title={hasFilters ? 'No reports match your filters' : 'No reports yet'}
          description={
            hasFilters
              ? 'Try broadening your search terms or clearing the category, status, or location filter.'
              : 'Community infrastructure reports will appear here once residents submit them.'
          }
          actionLabel={hasFilters ? 'Clear filters' : undefined}
          onAction={hasFilters ? handleReset : undefined}
        />
      ) : viewMode === 'map' ? (
        <div id="explore-map-panel">
          <InteractiveMapPanel
            reports={mapReports}
            activeReportId={activeMapReportId}
            onSelectReport={handleMapSelectReport}
            onOpenReport={handleOpenMapReport}
            focusRequest={focusRequest}
            markersLoading={markersLoading}
            markersError={markersError}
            onRetryMarkers={handleRetryMarkers}
            markersTruncated={markersTruncated}
            markersTotal={markersTotal}
            heightClass="h-[480px] sm:h-[540px]"
          />
        </div>
      ) : (
        <div
          className={`grid grid-cols-1 ${
            viewMode === 'split' ? 'lg:grid-cols-12' : ''
          } gap-6 items-start`}
        >
          <div className={viewMode === 'split' ? 'lg:col-span-7 space-y-4' : 'space-y-4'}>
            <div
              className={`grid grid-cols-1 ${
                viewMode === 'list' ? 'md:grid-cols-2 lg:grid-cols-3' : 'md:grid-cols-2'
              } gap-4`}
            >
              {displayedReports.map((report) => {
                const canLocate = Boolean(getReportCoordinates(report));
                return (
                  <div key={report.id} id={`explore-report-card-${report.id}`}>
                    <ReportCard
                      report={report}
                      active={
                        activeMapReportId != null &&
                        String(activeMapReportId) === String(report.id)
                      }
                      onLocate={canLocate ? handleLocateReport : null}
                    />
                  </div>
                );
              })}
            </div>

            {pagination.total_pages > 1 && (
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
          </div>

          {viewMode === 'split' && (
            <div id="explore-map-panel" className="lg:col-span-5 lg:sticky lg:top-20">
              <InteractiveMapPanel
                reports={mapReports}
                activeReportId={activeMapReportId}
                onSelectReport={handleMapSelectReport}
                onOpenReport={handleOpenMapReport}
                focusRequest={focusRequest}
                markersLoading={markersLoading}
                markersError={markersError}
                onRetryMarkers={handleRetryMarkers}
                markersTruncated={markersTruncated}
                markersTotal={markersTotal}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
