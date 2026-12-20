import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Gauge,
  Layers,
  Loader2,
  MapPin,
  RefreshCw,
  Users,
} from 'lucide-react';
import { triageApi } from '../services/civicService.js';
import {
  BAND_ORDER,
  bandMeta,
  factorPercent,
  formatFactorValue,
  formatImpactScore,
  normalizeTriageOverview,
  priorityBadgeStyle,
} from '../utils/triage.js';

function formatShortDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Explainable deterministic triage panel shared by the admin and authority
 * overviews. Shows band counts, top impact reports with "Why?" factor
 * breakdowns, nearby clusters, and one-click application of the suggested
 * priority (recorded server-side with an audit trail).
 */
export function TriagePanel({ scope = 'admin', accessToken = null }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [applyingId, setApplyingId] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [actionMessage, setActionMessage] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const requestIdRef = useRef(0);

  const isAuthority = scope === 'authority';

  const fetchTriage = useCallback(
    async ({ silent = false } = {}) => {
      if (!accessToken) {
        setLoading(false);
        setError('Sign in to view impact triage.');
        return;
      }
      const requestId = ++requestIdRef.current;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const response = isAuthority
          ? await triageApi.authorityOverview({ limit: 10 }, accessToken)
          : await triageApi.adminOverview({ limit: 10 }, accessToken);
        if (requestId !== requestIdRef.current) return;
        setData(normalizeTriageOverview(response));
        setError(null);
      } catch (err) {
        if (requestId !== requestIdRef.current) return;
        setError(err?.message || 'Unable to load triage overview.');
      } finally {
        if (requestId === requestIdRef.current && !silent) {
          setLoading(false);
        }
      }
    },
    [accessToken, isAuthority]
  );

  useEffect(() => {
    fetchTriage();
    return () => {
      requestIdRef.current += 1;
    };
  }, [fetchTriage]);

  const handleApply = async (triage) => {
    const reportId = triage?.report?.id;
    if (!accessToken || !reportId || applyingId) return;
    setApplyingId(reportId);
    setActionError(null);
    setActionMessage('');
    try {
      const response = isAuthority
        ? await triageApi.authorityApply(
            reportId,
            { decision: 'accept' },
            accessToken
          )
        : await triageApi.adminApply(
            reportId,
            { decision: 'accept' },
            accessToken
          );
      const appliedPriority =
        response?.decision?.new_priority ||
        response?.triage?.current_priority ||
        triage.suggestedPriority;
      setActionMessage(
        `${triage.report.reference || 'Report'} priority set to ${appliedPriority}.`
      );
      await fetchTriage({ silent: true });
    } catch (err) {
      if (err?.status === 403) {
        setActionError(
          'You do not have permission to update this report priority.'
        );
      } else if (err?.status === 404) {
        setActionError('Report not found.');
      } else if (err?.status === 400 && err?.data) {
        const messages = Object.values(err.data)
          .flat()
          .filter((item) => typeof item === 'string' && item.trim());
        setActionError(
          messages.length > 0
            ? messages.join(' ')
            : 'Unable to apply the suggested priority.'
        );
      } else {
        setActionError(err?.message || 'Unable to apply suggested priority.');
      }
    } finally {
      setApplyingId(null);
    }
  };

  const reportLink = (reportId) =>
    isAuthority ? `/authority/reports/${reportId}` : `/reports/${reportId}`;

  return (
    <section
      aria-labelledby="triage-panel-heading"
      className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <h2
            id="triage-panel-heading"
            className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8] inline-flex items-center gap-2"
          >
            <Gauge
              className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9]"
              aria-hidden="true"
            />
            <span>Impact triage &amp; clusters</span>
          </h2>
          <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
            {isAuthority
              ? 'Explainable impact scores and nearby issue clusters for reports assigned to your organization.'
              : 'Explainable impact scores and nearby issue clusters across all public reports.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchTriage()}
          disabled={loading || !accessToken}
          className="px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] text-xs font-semibold text-[#263746] dark:text-[#A6B4BF] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] disabled:opacity-50 inline-flex items-center gap-1.5 self-start"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </button>
      </div>

      {actionError && (
        <p
          role="alert"
          className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded p-2.5 flex items-start gap-1.5"
        >
          <AlertCircle
            className="w-3.5 h-3.5 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span>{actionError}</span>
        </p>
      )}
      {actionMessage && (
        <p
          role="status"
          className="text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded p-2.5 flex items-start gap-1.5"
        >
          <CheckCircle2
            className="w-3.5 h-3.5 shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <span>{actionMessage}</span>
        </p>
      )}

      {loading && (
        <div role="status" aria-live="polite" className="space-y-4">
          <span className="sr-only">Loading impact triage...</span>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((item) => (
              <div
                key={item}
                className="h-20 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] animate-pulse"
              />
            ))}
          </div>
          <div className="h-56 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] animate-pulse" />
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="rounded border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-3 flex items-start justify-between gap-3 text-xs text-red-800 dark:text-red-300"
        >
          <span className="flex items-start gap-2">
            <AlertCircle
              className="w-4 h-4 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>Unable to load triage: {error}</span>
          </span>
          <button
            type="button"
            onClick={() => fetchTriage()}
            className="shrink-0 font-semibold underline"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && data && (
        <>
          {data.summary.total === 0 ? (
            <p className="text-sm text-[#64748B] dark:text-[#A6B4BF] rounded border border-dashed border-[#CBD5E1] dark:border-[#30414D] p-5 text-center">
              No reports in this scope yet. Impact scores and clusters are
              calculated automatically as reports are submitted.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                <span>
                  {data.summary.total} report(s) scored, {data.summary.openTotal}{' '}
                  open
                </span>
                <span className="font-mono">
                  {data.version || 'triage-v1'}
                </span>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {BAND_ORDER.map((band) => {
                  const meta = bandMeta(band);
                  const count = data.summary.bands[band] || 0;
                  const pct =
                    data.summary.total > 0
                      ? Math.round((count / data.summary.total) * 100)
                      : 0;
                  return (
                    <div
                      key={band}
                      className="rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] p-3.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${meta.badge}`}
                        >
                          {band}
                        </span>
                        <span className="text-[11px] text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
                          {pct}%
                        </span>
                      </div>
                      <p className="text-2xl font-bold text-[#102A43] dark:text-[#F2F6F8] tabular-nums">
                        {count}
                      </p>
                      <div className="h-1.5 rounded-full bg-white dark:bg-[#192630] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${meta.bar}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <details className="text-xs text-[#64748B] dark:text-[#A6B4BF] rounded border border-[#E2E8F0] dark:border-[#30414D] p-3">
                <summary className="cursor-pointer font-medium text-[#168C83] dark:text-[#35B8A9]">
                  How scoring works
                </summary>
                <div className="mt-2.5 space-y-2">
                  <p>
                    Each report receives a 0-100 impact score from six
                    transparent factors. Suggested priority bands: Critical at{' '}
                    {data.scoring.thresholds.critical}+, High at{' '}
                    {data.scoring.thresholds.high}+, Medium at{' '}
                    {data.scoring.thresholds.medium}+, otherwise Low.
                  </p>
                  <ul className="flex flex-wrap gap-1.5">
                    {data.scoring.factors.map((factor) => (
                      <li
                        key={factor.key}
                        className="px-2 py-1 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820]"
                      >
                        {factor.label}{' '}
                        <span className="font-mono font-semibold">
                          max {factor.max}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p>
                    Clustering groups reports in the same category within{' '}
                    {data.scoring.clusterRadiusMeters} m and{' '}
                    {data.scoring.clusterWindowDays} days. Hidden reports are
                    excluded from clusters and authority views.
                  </p>
                </div>
              </details>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                    Top impact reports
                  </h3>
                  <span className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                    Ranked by deterministic score
                  </span>
                </div>

                {data.topReports.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                    No scored reports yet.
                  </p>
                ) : (
                  <ol className="space-y-2.5">
                    {data.topReports.map((triage) => {
                      const report = triage.report;
                      const meta = bandMeta(triage.band);
                      const isExpanded = expandedId === report.id;
                      const factorsId = `triage-factors-${scope}-${report.id}`;
                      const isApplying = applyingId === report.id;
                      const needsApply =
                        triage.suggestedPriority !== triage.currentPriority;
                      const locationBits = [report.location, report.lga, report.state]
                        .filter(Boolean)
                        .join(', ');
                      return (
                        <li
                          key={report.id ?? triage.computedAt}
                          className="rounded border border-[#E2E8F0] dark:border-[#30414D] p-3.5 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                {report.id ? (
                                  <Link
                                    to={reportLink(report.id)}
                                    className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8] hover:text-[#168C83] dark:hover:text-[#35B8A9] hover:underline"
                                  >
                                    {report.reference || `Report #${report.id}`}
                                  </Link>
                                ) : (
                                  <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                                    {report.reference}
                                  </span>
                                )}
                                <span
                                  className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${priorityBadgeStyle(
                                    triage.suggestedPriority
                                  )}`}
                                >
                                  Suggested: {triage.suggestedPriority}
                                </span>
                                {needsApply && (
                                  <span className="text-[#64748B] dark:text-[#A6B4BF]">
                                    Current: {triage.currentPriority}
                                  </span>
                                )}
                                {triage.cluster &&
                                  triage.cluster.reportCount > 1 && (
                                    <span className="inline-flex items-center gap-1 text-[#64748B] dark:text-[#A6B4BF]">
                                      <Layers
                                        className="w-3 h-3"
                                        aria-hidden="true"
                                      />
                                      Cluster of {triage.cluster.reportCount}
                                    </span>
                                  )}
                              </div>
                              <h4 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] break-words">
                                {report.title || 'Untitled report'}
                              </h4>
                              <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span>{report.categoryName}</span>
                                {locationBits && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin
                                      className="w-3 h-3"
                                      aria-hidden="true"
                                    />
                                    {locationBits}
                                  </span>
                                )}
                                <span className="inline-flex items-center gap-1">
                                  <Users
                                    className="w-3 h-3"
                                    aria-hidden="true"
                                  />
                                  {report.supportersCount} supporter(s)
                                </span>
                              </p>
                            </div>
                            <span
                              className={`px-2.5 py-1 rounded border text-sm font-bold tabular-nums shrink-0 ${meta.score}`}
                              title={`Impact score ${formatImpactScore(
                                triage.score
                              )} (${triage.band})`}
                            >
                              {formatImpactScore(triage.score)}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedId((prev) =>
                                  prev === report.id ? null : report.id
                                )
                              }
                              aria-expanded={isExpanded}
                              aria-controls={factorsId}
                              className="px-2.5 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-[11px] font-semibold text-[#263746] dark:text-[#A6B4BF] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] inline-flex items-center gap-1"
                            >
                              {isExpanded ? (
                                <ChevronUp
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                              ) : (
                                <ChevronDown
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                              )}
                              <span>Why this priority?</span>
                            </button>

                            {needsApply ? (
                              <button
                                type="button"
                                onClick={() => handleApply(triage)}
                                disabled={isApplying || applyingId !== null}
                                aria-busy={isApplying || undefined}
                                className="px-2.5 py-1.5 rounded bg-[#102A43] hover:bg-[#1b3c5e] dark:bg-[#35B8A9] dark:hover:bg-[#2aa395] text-white dark:text-[#101820] text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
                              >
                                {isApplying ? (
                                  <Loader2
                                    className="w-3.5 h-3.5 animate-spin"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <CheckCircle2
                                    className="w-3.5 h-3.5"
                                    aria-hidden="true"
                                  />
                                )}
                                <span>
                                  {isApplying
                                    ? 'Applying...'
                                    : 'Apply suggested priority'}
                                </span>
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                                Current priority matches suggestion
                              </span>
                            )}

                            {report.createdAt && (
                              <span className="text-[11px] text-[#64748B] dark:text-[#A6B4BF] inline-flex items-center gap-1 ml-auto">
                                <Clock
                                  className="w-3 h-3"
                                  aria-hidden="true"
                                />
                                {formatShortDate(report.createdAt)}
                              </span>
                            )}
                          </div>

                          {isExpanded && (
                            <div
                              id={factorsId}
                              className="rounded bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D] p-3 space-y-2"
                            >
                              {triage.factors.length === 0 ? (
                                <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                                  No factor breakdown available.
                                </p>
                              ) : (
                                <ul className="space-y-2">
                                  {triage.factors.map((factor) => {
                                    const pct = factorPercent(factor);
                                    return (
                                      <li
                                        key={factor.key}
                                        className="space-y-1"
                                      >
                                        <div className="flex items-start justify-between gap-2 text-[11px]">
                                          <span className="text-[#263746] dark:text-[#F2F6F8]">
                                            <span className="font-semibold">
                                              {factor.label}
                                            </span>
                                            {factor.detail ? (
                                              <span className="text-[#64748B] dark:text-[#A6B4BF]">
                                                {' '}
                                                - {factor.detail}
                                              </span>
                                            ) : null}
                                          </span>
                                          <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8] tabular-nums shrink-0">
                                            {formatFactorValue(factor)}
                                          </span>
                                        </div>
                                        <div className="h-1.5 rounded-full bg-white dark:bg-[#192630] overflow-hidden">
                                          <div
                                            className={`h-full rounded-full ${meta.bar}`}
                                            style={{
                                              width: `${Math.max(
                                                pct,
                                                factor.value > 0 ? 4 : 0
                                              )}%`,
                                            }}
                                          />
                                        </div>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                              <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF] border-t border-[#E2E8F0] dark:border-[#30414D] pt-2">
                                Total impact score:{' '}
                                <span className="font-mono font-semibold">
                                  {formatImpactScore(triage.score)}
                                </span>{' '}
                                ({triage.band})
                                {triage.computedAt
                                  ? ` | computed ${formatShortDate(
                                      triage.computedAt
                                    )}`
                                  : ''}
                              </p>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                    Nearby issue clusters
                  </h3>
                  <span className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                    Same category within {data.scoring.clusterRadiusMeters} m
                  </span>
                </div>

                {data.clusters.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                    No nearby clusters yet. Reports with coordinates in the
                    same category are grouped automatically.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {data.clusters.map((cluster) => (
                      <div
                        key={cluster.id}
                        className="rounded border border-[#E2E8F0] dark:border-[#30414D] p-3.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] truncate">
                              {cluster.categoryName}
                            </h4>
                            <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                              {[cluster.lga, cluster.state]
                                .filter(Boolean)
                                .join(', ') || 'Location not specified'}
                            </p>
                          </div>
                          <span className="px-2 py-0.5 rounded border text-[11px] font-semibold bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/50 dark:text-teal-200 dark:border-teal-800 shrink-0">
                            {cluster.reportCount} reports
                          </span>
                        </div>
                        <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                          {cluster.supporterCount} supporter(s) &middot;{' '}
                          {cluster.openCount} open
                          {cluster.lastReportedAt
                            ? ` &middot; latest ${formatShortDate(
                                cluster.lastReportedAt
                              )}`
                            : ''}
                        </p>
                        {cluster.members.length > 0 && (
                          <ul className="space-y-1 border-t border-[#E2E8F0] dark:border-[#30414D] pt-2">
                            {cluster.members.slice(0, 5).map((member) => (
                              <li
                                key={member.id ?? member.reference}
                                className="flex items-center justify-between gap-2 text-[11px]"
                              >
                                {member.id ? (
                                  <Link
                                    to={reportLink(member.id)}
                                    className="font-mono font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline shrink-0"
                                  >
                                    {member.reference}
                                  </Link>
                                ) : (
                                  <span className="font-mono font-semibold">
                                    {member.reference}
                                  </span>
                                )}
                                <span className="text-[#263746] dark:text-[#A6B4BF] truncate">
                                  {member.title}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {cluster.membersTruncated && (
                          <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
                            Showing the 10 most recent reports in this cluster.
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
