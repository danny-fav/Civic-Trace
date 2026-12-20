/**
 * Deterministic triage and AI copilot helpers.
 *
 * Backend payloads are normalized into predictable camelCase shapes so the
 * admin/authority panels render safely even when fields are missing. All
 * helpers are pure functions so they can be unit tested under Node.
 */

export const BAND_ORDER = ['Critical', 'High', 'Medium', 'Low'];

export const BAND_META = {
  Critical: {
    label: 'Critical',
    badge:
      'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-200 dark:border-red-800',
    bar: 'bg-red-600 dark:bg-red-400',
    score:
      'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-200 dark:border-red-800',
  },
  High: {
    label: 'High',
    badge:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800',
    bar: 'bg-amber-500 dark:bg-amber-400',
    score:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800',
  },
  Medium: {
    label: 'Medium',
    badge:
      'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-200 dark:border-blue-800',
    bar: 'bg-blue-600 dark:bg-blue-400',
    score:
      'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-200 dark:border-blue-800',
  },
  Low: {
    label: 'Low',
    badge:
      'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600',
    bar: 'bg-slate-500 dark:bg-slate-400',
    score:
      'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600',
  },
};

export const PRIORITY_BADGE_STYLES = {
  Critical:
    'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-200 dark:border-red-800',
  High:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800',
  Normal:
    'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-200 dark:border-blue-800',
  Low:
    'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600',
};

export const DEFAULT_SCORE_THRESHOLDS = {
  critical: 70,
  high: 45,
  medium: 22,
};

export const DEFAULT_SCORING_FACTORS = [
  { key: 'severity', label: 'Severity signals in wording', max: 25 },
  { key: 'support', label: 'Resident supports', max: 20 },
  { key: 'cluster', label: 'Nearby related reports', max: 15 },
  { key: 'recency', label: 'Recency', max: 15 },
  { key: 'sla_pressure', label: 'SLA pressure', max: 15 },
  { key: 'category_urgency', label: 'Category urgency', max: 8 },
];

const PRIORITY_VALUES = new Set(['Low', 'Normal', 'High', 'Critical']);

function safeNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function nullableNumber(value) {
  if (value == null || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function safeString(value) {
  return typeof value === 'string' ? value : '';
}

export function normalizeBand(band, score = 0, thresholds = DEFAULT_SCORE_THRESHOLDS) {
  if (band && BAND_META[band]) return band;
  const numericScore = safeNumber(score);
  const critical = safeNumber(thresholds?.critical, DEFAULT_SCORE_THRESHOLDS.critical);
  const high = safeNumber(thresholds?.high, DEFAULT_SCORE_THRESHOLDS.high);
  const medium = safeNumber(thresholds?.medium, DEFAULT_SCORE_THRESHOLDS.medium);
  if (numericScore >= critical) return 'Critical';
  if (numericScore >= high) return 'High';
  if (numericScore >= medium) return 'Medium';
  return 'Low';
}

export function normalizePriority(priority, fallback = 'Normal') {
  return PRIORITY_VALUES.has(priority) ? priority : fallback;
}

export function normalizeFactor(raw) {
  const item = raw && typeof raw === 'object' ? raw : {};
  const max = Math.max(0, safeNumber(item.max));
  const value = clamp(safeNumber(item.value), 0, max > 0 ? max : Number.MAX_SAFE_INTEGER);
  return {
    key: safeString(item.key),
    label: safeString(item.label) || safeString(item.key),
    value,
    max,
    detail: safeString(item.detail),
  };
}

export function normalizeReportBrief(raw) {
  const report = raw && typeof raw === 'object' ? raw : {};
  return {
    id: report.id ?? null,
    reference: safeString(report.reference),
    title: safeString(report.title),
    categoryName: safeString(report.category_name) || 'Uncategorised',
    categorySlug: safeString(report.category_slug),
    status: safeString(report.status),
    priority: normalizePriority(report.priority),
    state: safeString(report.state),
    lga: safeString(report.lga),
    location: safeString(report.location),
    latitude: nullableNumber(report.latitude),
    longitude: nullableNumber(report.longitude),
    supportersCount: Math.max(0, safeNumber(report.supporters_count)),
    createdAt: safeString(report.created_at),
  };
}

export function normalizeCluster(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cluster = raw;
  const members = (Array.isArray(cluster.members) ? cluster.members : []).map(
    normalizeReportBrief
  );
  return {
    id: cluster.id ?? null,
    categorySlug: safeString(cluster.category_slug),
    categoryName: safeString(cluster.category_name) || 'Uncategorised',
    state: safeString(cluster.state),
    lga: safeString(cluster.lga),
    latitude: nullableNumber(cluster.latitude),
    longitude: nullableNumber(cluster.longitude),
    reportCount: Math.max(0, safeNumber(cluster.report_count)),
    supporterCount: Math.max(0, safeNumber(cluster.supporter_count)),
    openCount: Math.max(0, safeNumber(cluster.open_count)),
    firstReportedAt: safeString(cluster.first_reported_at),
    lastReportedAt: safeString(cluster.last_reported_at),
    members,
    membersTruncated: Boolean(cluster.members_truncated),
  };
}

export function normalizeTriage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const triage = raw;
  const report = normalizeReportBrief(triage.report);
  const score = clamp(safeNumber(triage.score), 0, 100);
  const band = normalizeBand(triage.band, score);
  const currentPriority = normalizePriority(
    triage.current_priority ?? report.priority,
    'Normal'
  );
  const suggestedPriority = normalizePriority(
    triage.suggested_priority,
    currentPriority
  );
  return {
    report,
    score,
    band,
    suggestedPriority,
    currentPriority,
    factors: (Array.isArray(triage.factors) ? triage.factors : []).map(
      normalizeFactor
    ),
    version: safeString(triage.version),
    computedAt: safeString(triage.computed_at),
    cluster: normalizeCluster(triage.cluster),
  };
}

export function normalizeTriageOverview(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const summaryRaw =
    data.summary && typeof data.summary === 'object' ? data.summary : {};
  const bandsRaw =
    summaryRaw.bands && typeof summaryRaw.bands === 'object'
      ? summaryRaw.bands
      : {};
  const scoringRaw =
    data.scoring && typeof data.scoring === 'object' ? data.scoring : {};
  const thresholdsRaw =
    scoringRaw.thresholds && typeof scoringRaw.thresholds === 'object'
      ? scoringRaw.thresholds
      : {};

  const thresholds = {
    critical: safeNumber(
      thresholdsRaw.critical,
      DEFAULT_SCORE_THRESHOLDS.critical
    ),
    high: safeNumber(thresholdsRaw.high, DEFAULT_SCORE_THRESHOLDS.high),
    medium: safeNumber(thresholdsRaw.medium, DEFAULT_SCORE_THRESHOLDS.medium),
  };

  const bands = { Critical: 0, High: 0, Medium: 0, Low: 0 };
  BAND_ORDER.forEach((band) => {
    bands[band] = Math.max(0, safeNumber(bandsRaw[band]));
  });

  const scoringFactors = (
    Array.isArray(scoringRaw.factors) && scoringRaw.factors.length > 0
      ? scoringRaw.factors
      : DEFAULT_SCORING_FACTORS
  ).map((factor, index) => ({
    key: safeString(factor?.key) || `factor_${index}`,
    label:
      safeString(factor?.label) ||
      DEFAULT_SCORING_FACTORS[index]?.label ||
      'Score factor',
    max: Math.max(0, safeNumber(factor?.max)),
  }));

  const organizationRaw = data.organization;
  return {
    scope: safeString(data.scope),
    version: safeString(data.version),
    generatedAt: safeString(data.generated_at),
    organization:
      organizationRaw && typeof organizationRaw === 'object'
        ? {
            id: organizationRaw.id ?? null,
            name: safeString(organizationRaw.name),
            code: safeString(organizationRaw.code),
          }
        : null,
    summary: {
      total: Math.max(0, safeNumber(summaryRaw.total)),
      openTotal: Math.max(0, safeNumber(summaryRaw.open_total)),
      bands,
    },
    scoring: {
      factors: scoringFactors,
      thresholds,
      clusterRadiusMeters: Math.max(
        0,
        safeNumber(scoringRaw.cluster_radius_meters, 500)
      ),
      clusterWindowDays: Math.max(
        0,
        safeNumber(scoringRaw.cluster_window_days, 45)
      ),
    },
    topReports: (Array.isArray(data.top_reports) ? data.top_reports : [])
      .map(normalizeTriage)
      .filter(Boolean),
    clusters: (Array.isArray(data.clusters) ? data.clusters : [])
      .map(normalizeCluster)
      .filter(Boolean),
  };
}

export function bandMeta(band) {
  return BAND_META[band] || BAND_META.Low;
}

export function priorityBadgeStyle(priority) {
  return PRIORITY_BADGE_STYLES[priority] || PRIORITY_BADGE_STYLES.Normal;
}

export function formatImpactScore(score) {
  const numeric = Number(score);
  if (!Number.isFinite(numeric)) return '0/100';
  return `${Math.round(clamp(numeric, 0, 100))}/100`;
}

export function factorPercent(factor) {
  const max = safeNumber(factor?.max);
  if (max <= 0) return 0;
  return Math.round(clamp((safeNumber(factor?.value) / max) * 100, 0, 100));
}

export function formatFactorValue(factor) {
  const value = Math.round(safeNumber(factor?.value));
  const max = Math.round(safeNumber(factor?.max));
  return max > 0 ? `${value}/${max}` : `${value}`;
}

export function confidencePercent(confidence) {
  return Math.round(clamp(safeNumber(confidence), 0, 1) * 100);
}

export function formatConfidence(confidence) {
  if (confidence == null || !Number.isFinite(Number(confidence))) return '-';
  return `${confidencePercent(confidence)}%`;
}

export function confidenceTone(confidence) {
  const numeric = safeNumber(confidence);
  if (numeric >= 0.75) return 'high';
  if (numeric >= 0.5) return 'medium';
  return 'low';
}

export function normalizeAiStatus(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const configuredProvider =
    safeString(data.configured_provider) || 'heuristic';
  const effectiveProvider = safeString(data.effective_provider) || 'heuristic';
  const shadowMode = Boolean(data.shadow_mode);
  const enabled = Boolean(data.enabled);
  const available =
    data.available === undefined
      ? enabled && effectiveProvider !== 'disabled'
      : Boolean(data.available);
  return {
    enabled,
    available,
    configuredProvider,
    effectiveProvider,
    model: safeString(data.model),
    shadowMode,
    mode: safeString(data.mode) || (shadowMode ? 'shadow' : 'assist'),
    fallbackProvider: safeString(data.fallback_provider) || 'heuristic',
    minConfidence: safeNumber(data.min_confidence, 0.35),
    notice: safeString(data.notice),
    scope: safeString(data.scope),
  };
}

export function normalizeAiSuggestion(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const suggestion = raw;
  const mode = safeString(suggestion.mode) || 'assist';
  const status = safeString(suggestion.status) || 'pending';
  const derivedCanDecide = status === 'pending' && mode !== 'shadow';
  return {
    id: suggestion.id ?? null,
    reportId: suggestion.report_id ?? null,
    kind: safeString(suggestion.kind) || 'summary',
    suggestedValue: safeString(suggestion.suggested_value),
    suggestedLabel: safeString(suggestion.suggested_label),
    confidence: clamp(safeNumber(suggestion.confidence), 0, 1),
    rationale: safeString(suggestion.rationale),
    data:
      suggestion.data && typeof suggestion.data === 'object' && !Array.isArray(suggestion.data)
        ? suggestion.data
        : {},
    provider: safeString(suggestion.provider),
    modelName: safeString(suggestion.model_name),
    mode,
    status,
    reviewedByLabel: safeString(suggestion.reviewed_by_label),
    reviewedAt: safeString(suggestion.reviewed_at),
    reviewNote: safeString(suggestion.review_note),
    createdAt: safeString(suggestion.created_at),
    canDecide:
      suggestion.can_decide === undefined
        ? derivedCanDecide
        : Boolean(suggestion.can_decide),
  };
}

export function normalizeAiSuggestionsPayload(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  return {
    reportId: data.report_id ?? null,
    ai: normalizeAiStatus(data.ai),
    suggestions: (Array.isArray(data.suggestions) ? data.suggestions : [])
      .map(normalizeAiSuggestion)
      .filter(Boolean),
    generated: Boolean(data.generated),
  };
}

const AI_KIND_LABELS = {
  category: 'Category',
  priority: 'Priority',
  summary: 'Summary',
  duplicate: 'Duplicate hint',
};

export function aiSuggestionKindLabel(kind) {
  return AI_KIND_LABELS[kind] || 'Suggestion';
}

const AI_STATUS_LABELS = {
  pending: 'Pending review',
  accepted: 'Accepted',
  rejected: 'Rejected',
  superseded: 'Superseded',
};

export function aiSuggestionStatusLabel(status) {
  return AI_STATUS_LABELS[status] || safeString(status) || 'Unknown';
}

const SUGGESTION_DATA_LABELS = {
  matched_keywords: 'Matched keywords',
  score: 'Impact score',
  band: 'Impact band',
  related_reports_nearby: 'Nearby related reports',
};

function humanizeKey(key) {
  return key
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatPreviewValue(value) {
  if (Array.isArray(value)) {
    const parts = value.map((item) => {
      if (item == null) return '';
      if (typeof item === 'object') return JSON.stringify(item);
      return String(item);
    });
    return parts.filter(Boolean).join(', ').slice(0, 160);
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return JSON.stringify(value).slice(0, 160);
  return String(value).slice(0, 160);
}

/**
 * Turn an AI suggestion's structured `data` object into short display rows.
 */
export function summarizeSuggestionData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  const rows = [];
  Object.entries(data).forEach(([key, value]) => {
    if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) {
      return;
    }
    rows.push({
      key,
      label: SUGGESTION_DATA_LABELS[key] || humanizeKey(key),
      value: formatPreviewValue(value),
    });
  });
  return rows.slice(0, 6);
}

/**
 * Build a user-facing message for AI endpoint failures.
 */
export function aiErrorMessage(err, fallback = 'Unable to complete the AI request.') {
  const status = err?.status;
  const detail =
    err?.data && typeof err.data === 'object' && typeof err.data.detail === 'string'
      ? err.data.detail
      : '';
  if (status === 429) {
    return 'AI generation limit reached (20 per hour). Please try again later.';
  }
  if (status === 503) {
    return detail || 'AI suggestions are currently disabled.';
  }
  if (status === 502) {
    return detail || 'The AI provider is unavailable right now. Deterministic triage still works.';
  }
  if (status === 403) {
    return detail || 'You do not have permission to use AI suggestions for this report.';
  }
  if (status === 404) {
    return detail || 'This report or suggestion could not be found.';
  }
  if (status === 409) {
    return detail || 'This suggestion was already reviewed. Refresh to see the latest state.';
  }
  if (status === 400) {
    if (detail) return detail;
    if (err?.data && typeof err.data === 'object') {
      const messages = Object.values(err.data)
        .flat()
        .filter((item) => typeof item === 'string' && item.trim());
      if (messages.length > 0) return messages.join(' ');
    }
    return 'The AI request was rejected.';
  }
  if (status === 401) {
    return 'Your sign-in session has expired. Please sign in again.';
  }
  return err?.message || fallback;
}
