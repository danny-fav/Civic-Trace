import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Info,
  Loader2,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { aiApi } from '../services/civicService.js';
import {
  aiErrorMessage,
  aiSuggestionKindLabel,
  aiSuggestionStatusLabel,
  confidencePercent,
  confidenceTone,
  formatConfidence,
  normalizeAiStatus,
  normalizeAiSuggestion,
  normalizeAiSuggestionsPayload,
  summarizeSuggestionData,
} from '../utils/triage.js';

const STATUS_BADGE_STYLES = {
  pending:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800',
  accepted:
    'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800',
  rejected:
    'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-200 dark:border-red-800',
  superseded:
    'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600',
};

const CONFIDENCE_BAR_STYLES = {
  high: 'bg-emerald-600 dark:bg-emerald-400',
  medium: 'bg-blue-600 dark:bg-blue-400',
  low: 'bg-amber-500 dark:bg-amber-400',
};

function formatDateTime(value) {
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

function modeBadge(ai) {
  if (!ai || !ai.enabled || ai.effectiveProvider === 'disabled') {
    return {
      label: 'Disabled',
      className:
        'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600',
    };
  }
  if (ai.shadowMode) {
    return {
      label: 'Shadow mode',
      className:
        'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800',
    };
  }
  return {
    label: 'Assist mode',
    className:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800',
  };
}

/**
 * Advisory AI triage copilot. Suggestions are generated server-side from
 * anonymised report context and require explicit human accept/reject.
 * Shadow-mode suggestions are read-only; disabled AI shows explanatory copy
 * while deterministic triage remains fully available.
 */
export function AiSuggestionsPanel({
  scope = 'authority',
  reportId,
  accessToken = null,
  onReportUpdated,
}) {
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [decidingKey, setDecidingKey] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [actionMessage, setActionMessage] = useState('');
  const [notes, setNotes] = useState({});
  const requestIdRef = useRef(0);

  const isAuthority = scope === 'authority';

  const load = useCallback(async () => {
    if (!accessToken || !reportId) {
      setLoading(false);
      setError('Sign in to view AI suggestions.');
      return;
    }
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const response = isAuthority
        ? await aiApi.authoritySuggestions(reportId, accessToken)
        : await aiApi.adminSuggestions(reportId, accessToken);
      if (requestId !== requestIdRef.current) return;
      setPayload(normalizeAiSuggestionsPayload(response));
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      setError(aiErrorMessage(err, 'Unable to load AI suggestions.'));
      setPayload(null);
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [accessToken, isAuthority, reportId]);

  useEffect(() => {
    setActionError(null);
    setActionMessage('');
    setNotes({});
    load();
    return () => {
      requestIdRef.current += 1;
    };
  }, [load]);

  const handleGenerate = async () => {
    if (!accessToken || !reportId || generating) return;
    setGenerating(true);
    setActionError(null);
    setActionMessage('');
    try {
      const response = isAuthority
        ? await aiApi.authorityGenerate(reportId, accessToken)
        : await aiApi.adminGenerate(reportId, accessToken);
      const normalized = normalizeAiSuggestionsPayload(response);
      setPayload(normalized);
      const count = normalized.suggestions.length;
      setActionMessage(
        count > 0
          ? `Generated ${count} suggestion(s) for human review.`
          : 'No suggestions were generated for this report.'
      );
    } catch (err) {
      setActionError(aiErrorMessage(err, 'Unable to generate AI suggestions.'));
    } finally {
      setGenerating(false);
    }
  };

  const handleDecision = async (suggestion, decision) => {
    if (!accessToken || !reportId || !suggestion?.id || decidingKey) return;
    const note = (notes[suggestion.id] || '').trim();
    setDecidingKey(`${suggestion.id}:${decision}`);
    setActionError(null);
    setActionMessage('');
    try {
      const body = note ? { decision, note } : { decision };
      const response = isAuthority
        ? await aiApi.authorityDecide(reportId, suggestion.id, body, accessToken)
        : await aiApi.adminDecide(reportId, suggestion.id, body, accessToken);
      const updated = normalizeAiSuggestion(response?.suggestion);
      if (updated) {
        setPayload((prev) =>
          prev
            ? {
                ...prev,
                suggestions: prev.suggestions.map((item) =>
                  item.id === updated.id ? updated : item
                ),
              }
            : prev
        );
      }
      if (response?.ai) {
        const ai = normalizeAiStatus(response.ai);
        setPayload((prev) => (prev ? { ...prev, ai } : prev));
      }
      setNotes((prev) => {
        if (!(suggestion.id in prev)) return prev;
        const next = { ...prev };
        delete next[suggestion.id];
        return next;
      });

      const applied = response?.applied || 'none';
      if (decision === 'reject') {
        setActionMessage('Suggestion rejected. The report was not changed.');
      } else if (applied === 'category') {
        setActionMessage(
          `Category updated to ${
            response?.report?.category_name || suggestion.suggestedLabel
          }.`
        );
      } else if (applied === 'priority') {
        setActionMessage(
          `Priority updated to ${
            response?.report?.priority || suggestion.suggestedLabel
          }.`
        );
      } else {
        setActionMessage('Suggestion accepted.');
      }

      if (
        onReportUpdated &&
        response?.report &&
        applied !== 'none'
      ) {
        onReportUpdated(response.report, response);
      }
    } catch (err) {
      setActionError(
        aiErrorMessage(err, 'Unable to record the review decision.')
      );
    } finally {
      setDecidingKey(null);
    }
  };

  const ai = payload?.ai || null;
  const badge = modeBadge(ai);
  const suggestions = payload?.suggestions || [];
  const headingId = `ai-suggestions-heading-${scope}-${reportId}`;
  const canGenerate = Boolean(
    ai && ai.enabled && ai.available && !generating && !loading
  );

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-lg border border-[#E2E8F0] dark:border-[#30414D] bg-white dark:bg-[#192630] p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <h2
            id={headingId}
            className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] inline-flex items-center gap-1.5"
          >
            <Sparkles
              className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9]"
              aria-hidden="true"
            />
            <span>AI triage copilot</span>
          </h2>
          <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
            Advisory category, priority, summary, and duplicate hints.
            Suggestions are never applied automatically; a human must accept or
            reject each one.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          {!loading && ai && (
            <span
              className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${badge.className}`}
            >
              {badge.label}
            </span>
          )}
          <button
            type="button"
            onClick={load}
            disabled={loading || generating}
            aria-label="Refresh AI suggestions"
            className="p-2 rounded border border-[#CBD5E1] dark:border-[#30414D] text-[#263746] dark:text-[#A6B4BF] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            onClick={handleGenerate}
            disabled={!canGenerate}
            aria-busy={generating || undefined}
            className="px-3 py-2 rounded bg-[#102A43] hover:bg-[#1b3c5e] dark:bg-[#35B8A9] dark:hover:bg-[#2aa395] text-white dark:text-[#101820] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {generating ? (
              <Loader2
                className="w-3.5 h-3.5 animate-spin"
                aria-hidden="true"
              />
            ) : (
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{generating ? 'Generating...' : 'Generate suggestions'}</span>
          </button>
        </div>
      </div>

      {!loading && ai && (
        <div className="text-[11px] text-[#64748B] dark:text-[#A6B4BF] space-y-1.5">
          {ai.notice && (
            <p className="flex items-start gap-1.5 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] p-2.5">
              <Info
                className="w-3.5 h-3.5 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{ai.notice}</span>
            </p>
          )}
          <p className="font-mono">
            Provider: {ai.effectiveProvider} | Model: {ai.model || 'n/a'}
          </p>
        </div>
      )}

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
        <div role="status" aria-live="polite" className="space-y-2.5">
          <span className="sr-only">Loading AI suggestions...</span>
          <div className="h-24 rounded bg-[#F5F7F8] dark:bg-[#101820] animate-pulse" />
          <div className="h-24 rounded bg-[#F5F7F8] dark:bg-[#101820] animate-pulse" />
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
            <span>Unable to load AI suggestions: {error}</span>
          </span>
          <button
            type="button"
            onClick={load}
            className="shrink-0 font-semibold underline"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && payload && suggestions.length === 0 && (
        <p className="text-sm text-[#64748B] dark:text-[#A6B4BF] rounded border border-dashed border-[#CBD5E1] dark:border-[#30414D] p-5 text-center">
          {ai && ai.enabled && ai.available
            ? 'No suggestions yet. Select "Generate suggestions" for advisory category, priority, summary, and duplicate hints.'
            : 'AI suggestions are disabled. Deterministic impact triage remains fully available.'}
        </p>
      )}

      {!loading && !error && suggestions.length > 0 && (
        <div className="space-y-3">
          {suggestions.map((suggestion) => {
            const tone = confidenceTone(suggestion.confidence);
            const dataRows = summarizeSuggestionData(suggestion.data);
            const isPending = suggestion.status === 'pending';
            const isShadow =
              suggestion.mode === 'shadow' || Boolean(ai && ai.shadowMode);
            const accepting = decidingKey === `${suggestion.id}:accept`;
            const rejecting = decidingKey === `${suggestion.id}:reject`;
            const busy = Boolean(decidingKey);
            const noteId = `ai-review-note-${scope}-${reportId}-${suggestion.id}`;
            const kindLabel = aiSuggestionKindLabel(suggestion.kind);
            return (
              <article
                key={suggestion.id}
                className="rounded border border-[#E2E8F0] dark:border-[#30414D] p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="px-2 py-0.5 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] font-semibold text-[#263746] dark:text-[#A6B4BF]">
                        {kindLabel}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border font-semibold ${
                          STATUS_BADGE_STYLES[suggestion.status] ||
                          STATUS_BADGE_STYLES.pending
                        }`}
                      >
                        {aiSuggestionStatusLabel(suggestion.status)}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] break-words">
                      {suggestion.suggestedLabel || kindLabel}
                    </h3>
                    {suggestion.kind === 'summary' ||
                    suggestion.kind === 'duplicate' ? (
                      <p className="text-xs text-[#263746] dark:text-[#A6B4BF] leading-relaxed">
                        {suggestion.suggestedValue}
                      </p>
                    ) : suggestion.kind === 'category' ? (
                      <p className="text-xs text-[#263746] dark:text-[#A6B4BF]">
                        Suggested category slug:{' '}
                        <span className="font-mono font-semibold">
                          {suggestion.suggestedValue}
                        </span>
                      </p>
                    ) : (
                      <p className="text-xs text-[#263746] dark:text-[#A6B4BF]">
                        Suggested priority:{' '}
                        <span className="font-semibold">
                          {suggestion.suggestedValue}
                        </span>
                      </p>
                    )}
                  </div>
                  <div className="w-28 shrink-0 space-y-1">
                    <div className="h-1.5 rounded-full bg-[#F5F7F8] dark:bg-[#101820] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          CONFIDENCE_BAR_STYLES[tone]
                        }`}
                        style={{
                          width: `${Math.max(
                            confidencePercent(suggestion.confidence),
                            suggestion.confidence > 0 ? 4 : 0
                          )}%`,
                        }}
                      />
                    </div>
                    <p className="text-[10px] text-right text-[#64748B] dark:text-[#A6B4BF] tabular-nums">
                      {formatConfidence(suggestion.confidence)} confidence
                    </p>
                  </div>
                </div>

                {suggestion.rationale && (
                  <p className="text-xs text-[#263746] dark:text-[#A6B4BF] leading-relaxed">
                    <span className="font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                      Rationale:{' '}
                    </span>
                    {suggestion.rationale}
                  </p>
                )}

                {dataRows.length > 0 && (
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                    {dataRows.map((row) => (
                      <div
                        key={row.key}
                        className="rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] px-2.5 py-1.5 min-w-0"
                      >
                        <dt className="text-[#64748B] dark:text-[#A6B4BF]">
                          {row.label}
                        </dt>
                        <dd className="font-medium text-[#102A43] dark:text-[#F2F6F8] break-words">
                          {row.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}

                <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF] font-mono">
                  {suggestion.provider || 'unknown provider'}
                  {suggestion.modelName ? ` / ${suggestion.modelName}` : ''}
                  {suggestion.createdAt
                    ? ` | ${formatDateTime(suggestion.createdAt)}`
                    : ''}
                </p>

                {isPending && isShadow && (
                  <p className="text-[11px] text-amber-800 dark:text-amber-200 border-t border-[#E2E8F0] dark:border-[#30414D] pt-2.5">
                    Shadow mode: this suggestion is recorded for evaluation only
                    and cannot be accepted or rejected.
                  </p>
                )}

                {isPending && !isShadow && suggestion.canDecide && (
                  <div className="border-t border-[#E2E8F0] dark:border-[#30414D] pt-3 space-y-2">
                    <label
                      htmlFor={noteId}
                      className="block text-[11px] font-medium text-[#102A43] dark:text-[#F2F6F8]"
                    >
                      Review note (optional)
                    </label>
                    <input
                      id={noteId}
                      type="text"
                      maxLength={255}
                      value={notes[suggestion.id] || ''}
                      onChange={(e) =>
                        setNotes((prev) => ({
                          ...prev,
                          [suggestion.id]: e.target.value,
                        }))
                      }
                      disabled={busy}
                      placeholder="Why are you accepting or rejecting this suggestion?"
                      className="w-full px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-xs text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDecision(suggestion, 'accept')}
                        disabled={busy}
                        className="px-3 py-1.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:hover:bg-[#2aa395] dark:text-[#101820] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {accepting ? (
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
                          {accepting ? 'Accepting...' : 'Accept suggestion'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecision(suggestion, 'reject')}
                        disabled={busy}
                        className="px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] text-[#263746] dark:text-[#A6B4BF] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {rejecting ? (
                          <Loader2
                            className="w-3.5 h-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <XCircle
                            className="w-3.5 h-3.5"
                            aria-hidden="true"
                          />
                        )}
                        <span>{rejecting ? 'Rejecting...' : 'Reject'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {isPending && !isShadow && !suggestion.canDecide && (
                  <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF] border-t border-[#E2E8F0] dark:border-[#30414D] pt-2.5">
                    Review controls are unavailable for this suggestion.
                  </p>
                )}

                {!isPending &&
                  (suggestion.reviewedByLabel ||
                    suggestion.reviewedAt ||
                    suggestion.reviewNote) && (
                    <p className="text-[11px] text-[#64748B] dark:text-[#A6B4BF] border-t border-[#E2E8F0] dark:border-[#30414D] pt-2.5">
                      {suggestion.reviewedByLabel
                        ? `Reviewed by ${suggestion.reviewedByLabel}`
                        : 'Reviewed'}
                      {suggestion.reviewedAt
                        ? ` on ${formatDateTime(suggestion.reviewedAt)}`
                        : ''}
                      {suggestion.reviewNote
                        ? ` - ${suggestion.reviewNote}`
                        : ''}
                    </p>
                  )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
