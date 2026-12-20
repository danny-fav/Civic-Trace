import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { analyticsApi } from '../services/civicService.js';
import {
  buildTrendBars,
  formatCount,
  formatHoursCompact,
  formatPercent,
  normalizeAnalytics,
} from '../utils/analytics.js';

/**
 * Operational analytics panel shared by the admin and authority overviews.
 *
 * `scope="admin"` requests platform-wide aggregates; `scope="authority"`
 * requests organization-scoped aggregates (enforced server-side). Includes
 * a monthly volume trend, resolution time, SLA breaches, hotspot lists, and
 * a CSV export of the scoped reports.
 */
export function AnalyticsPanel({ scope = 'admin', accessToken = null }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(null);
  const [exportMessage, setExportMessage] = useState('');
  const requestIdRef = useRef(0);

  const isAuthority = scope === 'authority';

  const fetchAnalytics = useCallback(async () => {
    if (!accessToken) {
      setLoading(false);
      setError('Sign in to view analytics.');
      return;
    }
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const response = isAuthority
        ? await analyticsApi.authorityOverview({}, accessToken)
        : await analyticsApi.adminOverview({}, accessToken);
      if (requestId !== requestIdRef.current) return;
      setData(normalizeAnalytics(response));
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      setError(err?.message || 'Unable to load analytics.');
      setData(null);
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [accessToken, isAuthority]);

  useEffect(() => {
    fetchAnalytics();
    return () => {
      requestIdRef.current += 1;
    };
  }, [fetchAnalytics]);

  const handleExport = async () => {
    if (exporting || !accessToken) return;
    setExportError(null);
    setExportMessage('');
    setExporting(true);
    try {
      const result = isAuthority
        ? await analyticsApi.authorityExportCsv(accessToken)
        : await analyticsApi.adminExportCsv(accessToken);
      setExportMessage(`Export downloaded: ${result.filename}`);
    } catch (err) {
      setExportError(
        err?.status === 403
          ? 'You do not have permission to export this data.'
          : err?.message || 'Unable to export CSV right now. Please try again.'
      );
    } finally {
      setExporting(false);
    }
  };

  const bars = data ? buildTrendBars(data.trends) : [];
  const hasAnyReports = Boolean(data && data.totals.total > 0);

  return (
    <section
      aria-labelledby="analytics-panel-heading"
      className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <h2
            id="analytics-panel-heading"
            className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8] inline-flex items-center gap-2"
          >
            <BarChart3 className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9]" aria-hidden="true" />
            <span>Operational analytics</span>
          </h2>
          <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
            {isAuthority
              ? 'Resolution performance, SLA breaches, and hotspots for reports assigned to your organization.'
              : 'Platform-wide resolution performance, SLA breaches, and emerging hotspots.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={fetchAnalytics}
            disabled={loading || !accessToken}
            className="px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] text-xs font-semibold text-[#263746] dark:text-[#A6B4BF] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting || loading || !accessToken}
            aria-busy={exporting}
            className="px-3 py-2 rounded bg-[#102A43] hover:bg-[#1b3c5e] dark:bg-[#35B8A9] dark:hover:bg-[#2aa395] text-white dark:text-[#101820] text-xs font-semibold disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            {exporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{exporting ? 'Exporting…' : 'Export CSV'}</span>
          </button>
        </div>
      </div>

      {exportError && (
        <p
          role="alert"
          className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded p-2.5 flex items-start gap-1.5"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{exportError}</span>
        </p>
      )}
      {exportMessage && (
        <p
          role="status"
          className="text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded p-2.5 flex items-start gap-1.5"
        >
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{exportMessage}</span>
        </p>
      )}

      {loading && (
        <div role="status" aria-live="polite" className="space-y-4">
          <span className="sr-only">Loading analytics…</span>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((item) => (
              <div
                key={item}
                className="h-24 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] animate-pulse"
              />
            ))}
          </div>
          <div className="h-48 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] animate-pulse" />
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="rounded border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-3 flex items-start justify-between gap-3 text-xs text-red-800 dark:text-red-300"
        >
          <span className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>Unable to load analytics: {error}</span>
          </span>
          <button
            type="button"
            onClick={fetchAnalytics}
            className="shrink-0 font-semibold underline"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && data && (
        <>
          {!hasAnyReports ? (
            <p className="text-sm text-[#64748B] dark:text-[#A6B4BF] rounded border border-dashed border-[#CBD5E1] dark:border-[#30414D] p-5 text-center">
              No reports in this scope yet. Analytics will populate as reports are submitted and
              resolved.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] p-3.5 space-y-1">
                  <p className="text-[11px] font-medium text-[#64748B] dark:text-[#A6B4BF] inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Avg resolution</span>
                  </p>
                  <p className="text-2xl font-bold text-[#102A43] dark:text-[#F2F6F8] tabular-nums">
                    {formatHoursCompact(data.resolution_time.average_hours)}
                  </p>
                  <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                    Median {formatHoursCompact(data.resolution_time.median_hours)} ·{' '}
                    {formatCount(data.resolution_time.resolved_count)} resolved
                  </p>
                </div>

                <div className="rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] p-3.5 space-y-1">
                  <p className="text-[11px] font-medium text-[#64748B] dark:text-[#A6B4BF] inline-flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>SLA breaches</span>
                  </p>
                  <p className="text-2xl font-bold text-[#B91C1C] dark:text-red-300 tabular-nums">
                    {formatCount(data.sla.breach_total)}
                  </p>
                  <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                    {formatCount(data.sla.breached)} resolved late · {formatCount(data.sla.overdue)}{' '}
                    overdue
                  </p>
                </div>

                <div className="rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] p-3.5 space-y-1">
                  <p className="text-[11px] font-medium text-[#64748B] dark:text-[#A6B4BF] inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>SLA met rate</span>
                  </p>
                  <p className="text-2xl font-bold text-[#102A43] dark:text-[#F2F6F8] tabular-nums">
                    {formatPercent(data.sla.met_rate)}
                  </p>
                  <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                    {formatCount(data.sla.met)} met · {formatCount(data.sla.at_risk)} at risk ·{' '}
                    {formatCount(data.sla.on_track)} on track
                  </p>
                </div>

                <div className="rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] p-3.5 space-y-1">
                  <p className="text-[11px] font-medium text-[#64748B] dark:text-[#A6B4BF] inline-flex items-center gap-1">
                    <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Resolution rate</span>
                  </p>
                  <p className="text-2xl font-bold text-[#102A43] dark:text-[#F2F6F8] tabular-nums">
                    {formatPercent(data.totals.resolution_rate)}
                  </p>
                  <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                    {formatCount(data.totals.resolved)} of {formatCount(data.totals.total)} reports ·{' '}
                    {formatCount(data.totals.total_supporters)} supporters
                  </p>
                </div>
              </div>

              <div className="rounded border border-[#E2E8F0] dark:border-[#30414D] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                    Report volume trend
                  </h3>
                  <div className="flex items-center gap-3 text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="w-2.5 h-2.5 rounded-sm bg-[#168C83] dark:bg-[#35B8A9]"
                        aria-hidden="true"
                      />
                      Created
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="w-2.5 h-2.5 rounded-sm bg-[#102A43] dark:bg-[#93C5FD]"
                        aria-hidden="true"
                      />
                      Resolved
                    </span>
                  </div>
                </div>

                {bars.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">No trend data yet.</p>
                ) : (
                  <div
                    className="flex items-end gap-2 sm:gap-3 h-36"
                    aria-hidden="true"
                  >
                    {bars.map((bar) => (
                      <div
                        key={bar.month}
                        className="flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-1.5"
                      >
                        <div className="flex items-end justify-center gap-1 w-full h-full">
                          <div
                            className="w-1/3 max-w-5 rounded-t bg-[#168C83] dark:bg-[#35B8A9]"
                            style={{ height: `${bar.createdPct}%` }}
                            title={`${bar.label}: ${bar.created} created`}
                          />
                          <div
                            className="w-1/3 max-w-5 rounded-t bg-[#102A43] dark:bg-[#93C5FD]"
                            style={{ height: `${bar.resolvedPct}%` }}
                            title={`${bar.label}: ${bar.resolved} resolved`}
                          />
                        </div>
                        <span className="text-[10px] text-[#64748B] dark:text-[#A6B4BF] whitespace-nowrap truncate max-w-full">
                          {bar.label}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <details className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                  <summary className="cursor-pointer font-medium text-[#168C83] dark:text-[#35B8A9]">
                    View trend data table
                  </summary>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <caption className="sr-only">
                        Monthly reports created and resolved
                      </caption>
                      <thead>
                        <tr className="border-b border-[#E2E8F0] dark:border-[#30414D]">
                          <th scope="col" className="py-1.5 pr-3 font-semibold">
                            Month
                          </th>
                          <th scope="col" className="py-1.5 pr-3 font-semibold">
                            Created
                          </th>
                          <th scope="col" className="py-1.5 font-semibold">
                            Resolved
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {bars.map((bar) => (
                          <tr
                            key={bar.month}
                            className="border-b border-[#E2E8F0]/60 dark:border-[#30414D]/60"
                          >
                            <th scope="row" className="py-1.5 pr-3 font-medium">
                              {bar.label}
                            </th>
                            <td className="py-1.5 pr-3 tabular-nums">{bar.created}</td>
                            <td className="py-1.5 tabular-nums">{bar.resolved}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded border border-[#E2E8F0] dark:border-[#30414D] p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#168C83] dark:text-[#35B8A9]" aria-hidden="true" />
                    <span>Top LGA hotspots</span>
                  </h3>
                  {data.hotspots.lgas.length === 0 ? (
                    <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">No location data yet.</p>
                  ) : (
                    <ol className="space-y-2.5">
                      {data.hotspots.lgas.slice(0, 6).map((item, index) => {
                        const max = data.hotspots.lgas[0].count || 1;
                        return (
                          <li key={`${item.state}-${item.lga}`} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-[#263746] dark:text-[#F2F6F8] truncate">
                                <span className="font-mono text-[#64748B] dark:text-[#A6B4BF] mr-1">
                                  {index + 1}.
                                </span>
                                {item.lga}
                                <span className="text-[#64748B] dark:text-[#A6B4BF] font-normal">
                                  {' '}
                                  · {item.state}
                                </span>
                              </span>
                              <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8] tabular-nums shrink-0">
                                {formatCount(item.count)}
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-[#F5F7F8] dark:bg-[#101820] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#168C83] dark:bg-[#35B8A9]"
                                style={{
                                  width: `${Math.max(6, Math.round((item.count / max) * 100))}%`,
                                }}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </div>

                <div className="rounded border border-[#E2E8F0] dark:border-[#30414D] p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#168C83] dark:text-[#35B8A9]" aria-hidden="true" />
                    <span>Top state hotspots</span>
                  </h3>
                  {data.hotspots.states.length === 0 ? (
                    <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">No location data yet.</p>
                  ) : (
                    <ol className="space-y-2.5">
                      {data.hotspots.states.slice(0, 6).map((item, index) => {
                        const max = data.hotspots.states[0].count || 1;
                        return (
                          <li key={item.state} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-[#263746] dark:text-[#F2F6F8] truncate">
                                <span className="font-mono text-[#64748B] dark:text-[#A6B4BF] mr-1">
                                  {index + 1}.
                                </span>
                                {item.state}
                              </span>
                              <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8] tabular-nums shrink-0">
                                {formatCount(item.count)}
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-[#F5F7F8] dark:bg-[#101820] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#102A43] dark:bg-[#93C5FD]"
                                style={{
                                  width: `${Math.max(6, Math.round((item.count / max) * 100))}%`,
                                }}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </div>

                <div className="rounded border border-[#E2E8F0] dark:border-[#30414D] p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                    Category workload
                  </h3>
                  {data.category_counts.length === 0 ? (
                    <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">No category data yet.</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {data.category_counts.slice(0, 6).map((item) => (
                        <li
                          key={item.slug || item.category}
                          className="flex items-start justify-between gap-2 text-xs"
                        >
                          <span className="min-w-0">
                            <span className="block font-medium text-[#263746] dark:text-[#F2F6F8] truncate">
                              {item.category}
                            </span>
                            <span className="block text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                              {formatCount(item.open)} open · avg{' '}
                              {formatHoursCompact(item.average_hours)}
                            </span>
                          </span>
                          <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8] tabular-nums shrink-0">
                            {formatCount(item.count)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
