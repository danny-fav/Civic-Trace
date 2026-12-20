import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Gauge,
  Layers,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { triageApi } from '../services/civicService.js';
import {
  bandMeta,
  factorPercent,
  formatFactorValue,
  formatImpactScore,
  normalizeTriage,
  priorityBadgeStyle,
} from '../utils/triage.js';

function formatComputedAt(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Compact per-report triage summary for the authority report detail page.
 * Shows the deterministic score, suggested vs current priority, factor
 * breakdown, cluster context, and one-click apply/refresh actions.
 */
export function ReportTriageSummary({
  reportId,
  accessToken = null,
  onPriorityApplied,
  refreshKey = 0,
  scope = 'authority',
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [applying, setApplying] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [actionMessage, setActionMessage] = useState('');
  const requestIdRef = useRef(0);

  const isAuthority = scope === 'authority';

  const fetchTriage = useCallback(async () => {
    if (!accessToken || !reportId) {
      setLoading(false);
      setError('Sign in to view triage details.');
      return;
    }
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const response = isAuthority
        ? await triageApi.authorityReport(reportId, accessToken)
        : await triageApi.adminReport(reportId, accessToken);
      if (requestId !== requestIdRef.current) return;
      setData(normalizeTriage(response));
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      setError(err?.message || 'Unable to load triage details.');
      setData(null);
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [accessToken, isAuthority, reportId]);

  useEffect(() => {
    fetchTriage();
    return () => {
      requestIdRef.current += 1;
    };
  }, [fetchTriage, refreshKey]);

  const handleRefresh = async () => {
    if (!accessToken || !reportId || refreshing) return;
    setRefreshing(true);
    setActionError(null);
    setActionMessage('');
    try {
      const response = isAuthority
        ? await triageApi.authorityRefresh(reportId, accessToken)
        : await triageApi.adminRefresh(reportId, accessToken);
      setData(normalizeTriage(response));
      setActionMessage('Triage score refreshed.');
    } catch (err) {
      setActionError(err?.message || 'Unable to refresh triage right now.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleApply = async () => {
    if (!accessToken || !reportId || !data || applying) return;
    setApplying(true);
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
      const updatedTriage = normalizeTriage(response?.triage) || data;
      const appliedPriority =
        response?.decision?.new_priority ||
        updatedTriage?.currentPriority ||
        data.suggestedPriority;
      setData(updatedTriage);
      setActionMessage(`Priority set to ${appliedPriority}.`);
      if (onPriorityApplied) onPriorityApplied(appliedPriority);
    } catch (err) {
      if (err?.status === 403) {
        setActionError('You do not have permission to update this priority.');
      } else if (err?.status === 404) {
        setActionError('Report not found.');
      } else {
        setActionError(
          err?.message || 'Unable to apply the suggested priority.'
        );
      }
    } finally {
      setApplying(false);
    }
  };

  const needsApply = Boolean(
    data && data.suggestedPriority !== data.currentPriority
  );

  return (
    <section
      aria-labelledby="report-triage-heading"
      className="rounded-lg border border-[#E2E8F0] dark:border-[#30414D] bg-white dark:bg-[#192630] p-5 space-y-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h2
            id="report-triage-heading"
            className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] inline-flex items-center gap-1.5"
          >
            <Gauge
              className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9]"
              aria-hidden="true"
            />
            <span>Impact triage</span>
          </h2>
          <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF]">
            Deterministic score with an explainable factor breakdown.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing || loading || !accessToken}
          aria-label="Refresh triage score"
          className="p-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-[#263746] dark:text-[#A6B4BF] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] disabled:opacity-50"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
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

      {loading ? (
        <div role="status" aria-live="polite" className="space-y-2.5">
          <span className="sr-only">Loading triage summary...</span>
          <div className="h-14 rounded bg-[#F5F7F8] dark:bg-[#101820] animate-pulse" />
          <div className="h-24 rounded bg-[#F5F7F8] dark:bg-[#101820] animate-pulse" />
        </div>
      ) : error ? (
        <div className="rounded border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-800 dark:text-red-300 space-y-2">
          <p className="flex items-start gap-2">
            <AlertCircle
              className="w-4 h-4 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>Unable to load triage: {error}</span>
          </p>
          <button
            type="button"
            onClick={fetchTriage}
            className="font-semibold underline"
          >
            Retry
          </button>
        </div>
      ) : data ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span
                className={`px-2.5 py-1.5 rounded border text-lg font-bold tabular-nums ${
                  bandMeta(data.band).score
                }`}
              >
                {formatImpactScore(data.score)}
              </span>
              <span
                className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                  bandMeta(data.band).badge
                }`}
              >
                {data.band}
              </span>
            </div>
            <div className="text-right text-[11px] text-[#64748B] dark:text-[#A6B4BF] space-y-1">
              <div className="flex items-center justify-end gap-1.5">
                <span>Current</span>
                <span
                  className={`px-1.5 py-0.5 rounded border font-semibold ${priorityBadgeStyle(
                    data.currentPriority
                  )}`}
                >
                  {data.currentPriority}
                </span>
              </div>
              <div className="flex items-center justify-end gap-1.5">
                <span>Suggested</span>
                <span
                  className={`px-1.5 py-0.5 rounded border font-semibold ${priorityBadgeStyle(
                    data.suggestedPriority
                  )}`}
                >
                  {data.suggestedPriority}
                </span>
              </div>
            </div>
          </div>

          {needsApply ? (
            <button
              type="button"
              onClick={handleApply}
              disabled={applying}
              aria-busy={applying || undefined}
              className="w-full px-3 py-2 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:hover:bg-[#2aa395] dark:text-[#101820] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {applying ? (
                <Loader2
                  className="w-3.5 h-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {applying
                  ? 'Applying...'
                  : `Apply suggested priority (${data.suggestedPriority})`}
              </span>
            </button>
          ) : (
            <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              Current priority matches the suggested priority.
            </p>
          )}

          {data.factors.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#A6B4BF]">
                Why this score?
              </h3>
              <ul className="space-y-2">
                {data.factors.map((factor) => {
                  const pct = factorPercent(factor);
                  return (
                    <li key={factor.key} className="space-y-1">
                      <div className="flex items-start justify-between gap-2 text-[11px]">
                        <span className="text-[#263746] dark:text-[#A6B4BF]">
                          <span className="font-medium">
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
                      <div className="h-1.5 rounded-full bg-[#F5F7F8] dark:bg-[#101820] overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            bandMeta(data.band).bar
                          }`}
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
            </div>
          )}

          {data.cluster && data.cluster.reportCount > 1 && (
            <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF] border-t border-[#E2E8F0] dark:border-[#30414D] pt-3 flex items-start gap-1.5">
              <Layers
                className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#168C83] dark:text-[#35B8A9]"
                aria-hidden="true"
              />
              <span>
                Part of a nearby cluster of {data.cluster.reportCount}{' '}
                report(s) in {data.cluster.categoryName} with{' '}
                {data.cluster.supporterCount} supporter(s).
              </span>
            </p>
          )}

          <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF] border-t border-[#E2E8F0] dark:border-[#30414D] pt-3">
            {data.version || 'triage-v1'}
            {data.computedAt
              ? ` | computed ${formatComputedAt(data.computedAt)}`
              : ''}
          </p>
        </>
      ) : null}
    </section>
  );
}
