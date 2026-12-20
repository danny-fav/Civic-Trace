import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aiErrorMessage,
  aiSuggestionKindLabel,
  aiSuggestionStatusLabel,
  bandMeta,
  confidenceTone,
  factorPercent,
  formatConfidence,
  formatFactorValue,
  formatImpactScore,
  normalizeAiStatus,
  normalizeAiSuggestion,
  normalizeAiSuggestionsPayload,
  normalizeTriage,
  normalizeTriageOverview,
  summarizeSuggestionData,
} from './triage.js';

test('normalizeTriageOverview fills defaults and preserves counts', () => {
  const empty = normalizeTriageOverview(null);
  assert.equal(empty.summary.total, 0);
  assert.deepEqual(empty.summary.bands, { Critical: 0, High: 0, Medium: 0, Low: 0 });
  assert.equal(empty.topReports.length, 0);
  assert.equal(empty.clusters.length, 0);
  assert.equal(empty.scoring.factors.length, 6);
  assert.equal(empty.scoring.thresholds.critical, 70);
  assert.equal(empty.scoring.clusterRadiusMeters, 500);
  assert.equal(empty.scoring.clusterWindowDays, 45);

  const overview = normalizeTriageOverview({
    scope: 'organization',
    version: 'triage-v1',
    generated_at: '2026-12-19T10:00:00Z',
    organization: { id: 2, name: 'Lagos Works', code: 'LGW' },
    summary: { total: 9, open_total: 5, bands: { Critical: 1, High: 2, Medium: 3, Low: 3 } },
    scoring: {
      factors: [{ key: 'severity', label: 'Severity signals in wording', max: 25 }],
      thresholds: { critical: 70, high: 45, medium: 22 },
      cluster_radius_meters: 500,
      cluster_window_days: 45,
    },
    top_reports: [
      {
        report: {
          id: 4,
          reference: 'CT-2026-0004',
          title: 'Collapsed drain',
          category_name: 'Drainage',
          category_slug: 'drainage',
          status: 'Submitted',
          priority: 'Normal',
          state: 'Lagos State',
          lga: 'Ikeja',
          supporters_count: 3,
        },
        score: 72,
        band: 'Critical',
        suggested_priority: 'Critical',
        current_priority: 'Normal',
        factors: [{ key: 'severity', label: 'Severity', value: 20, max: 25, detail: 'fire' }],
        version: 'triage-v1',
      },
    ],
    clusters: [
      {
        id: 1,
        category_name: 'Drainage',
        category_slug: 'drainage',
        report_count: 2,
        supporter_count: 4,
        open_count: 2,
        members: [{ id: 4, reference: 'CT-2026-0004' }],
      },
    ],
  });
  assert.equal(overview.scope, 'organization');
  assert.equal(overview.organization.code, 'LGW');
  assert.equal(overview.summary.bands.Critical, 1);
  assert.equal(overview.summary.openTotal, 5);
  assert.equal(overview.topReports[0].suggestedPriority, 'Critical');
  assert.equal(overview.topReports[0].currentPriority, 'Normal');
  assert.equal(overview.topReports[0].factors[0].value, 20);
  assert.equal(overview.clusters[0].reportCount, 2);
  assert.equal(overview.clusters[0].members[0].reference, 'CT-2026-0004');
});

test('normalizeTriage derives band and defaults missing priorities', () => {
  assert.equal(normalizeTriage(null), null);
  const triage = normalizeTriage({
    report: { id: 1, reference: 'CT-1', priority: 'Low' },
    score: 130,
    suggested_priority: 'Bogus',
    factors: [{ key: 'support', label: 'Supports', value: 40, max: 20 }],
    cluster: { id: 3, report_count: 1 },
  });
  assert.equal(triage.score, 100);
  assert.equal(triage.band, 'Critical');
  assert.equal(triage.suggestedPriority, 'Low');
  assert.equal(triage.factors[0].value, 20);
  assert.equal(triage.cluster.reportCount, 1);
});

test('formatting helpers clamp scores, factor values, and confidence', () => {
  assert.equal(formatImpactScore(72.4), '72/100');
  assert.equal(formatImpactScore('nope'), '0/100');
  assert.equal(formatImpactScore(150), '100/100');
  assert.equal(factorPercent({ value: 12, max: 25 }), 48);
  assert.equal(factorPercent({ value: 3, max: 0 }), 0);
  assert.equal(formatFactorValue({ value: 12, max: 25 }), '12/25');
  assert.equal(formatConfidence(0.825), '83%');
  assert.equal(formatConfidence(null), '-');
  assert.equal(confidenceTone(0.8), 'high');
  assert.equal(confidenceTone(0.55), 'medium');
  assert.equal(confidenceTone(0.2), 'low');
  assert.equal(bandMeta('Unknown').label, 'Low');
  assert.equal(bandMeta('Critical').label, 'Critical');
});

test('normalizeAiStatus copes with missing and disabled payloads', () => {
  const fallback = normalizeAiStatus(null);
  assert.equal(fallback.enabled, false);
  assert.equal(fallback.available, false);
  assert.equal(fallback.effectiveProvider, 'heuristic');
  assert.equal(fallback.shadowMode, false);
  assert.equal(fallback.mode, 'assist');

  const status = normalizeAiStatus({
    enabled: true,
    available: true,
    configured_provider: 'openai',
    effective_provider: 'openai',
    model: 'gpt-4o-mini',
    shadow_mode: true,
    mode: 'shadow',
    notice: 'Shadow mode.',
    min_confidence: 0.4,
  });
  assert.equal(status.configuredProvider, 'openai');
  assert.equal(status.effectiveProvider, 'openai');
  assert.equal(status.shadowMode, true);
  assert.equal(status.mode, 'shadow');
  assert.equal(status.notice, 'Shadow mode.');
});

test('AI suggestion normalization hides decision controls in shadow mode', () => {
  const shadow = normalizeAiSuggestion({
    id: 7,
    kind: 'category',
    suggested_value: 'drainage',
    suggested_label: 'Drainage and flooding',
    confidence: 1.4,
    mode: 'shadow',
    status: 'pending',
  });
  assert.equal(shadow.confidence, 1);
  assert.equal(shadow.canDecide, false);
  assert.equal(shadow.suggestedLabel, 'Drainage and flooding');

  const payload = normalizeAiSuggestionsPayload({
    report_id: 5,
    ai: { enabled: true, available: true, shadow_mode: false },
    suggestions: [{ id: 8, kind: 'priority', confidence: 0.7, status: 'pending' }],
  });
  assert.equal(payload.reportId, 5);
  assert.equal(payload.suggestions[0].canDecide, true);
  assert.equal(payload.ai.enabled, true);
  assert.equal(normalizeAiSuggestionsPayload(null).suggestions.length, 0);
});

test('AI labels and structured data previews are deterministic', () => {
  assert.equal(aiSuggestionKindLabel('category'), 'Category');
  assert.equal(aiSuggestionKindLabel('unknown'), 'Suggestion');
  assert.equal(aiSuggestionStatusLabel('accepted'), 'Accepted');
  assert.equal(aiSuggestionStatusLabel(''), 'Unknown');

  const rows = summarizeSuggestionData({
    matched_keywords: ['pothole', 'road'],
    score: 61,
    band: 'High',
    related_reports_nearby: 3,
    empty: null,
    nested: { a: 1 },
  });
  assert.equal(rows[0].label, 'Matched keywords');
  assert.equal(rows[0].value, 'pothole, road');
  assert.equal(rows[1].label, 'Impact score');
  assert.equal(rows[2].label, 'Impact band');
  assert.equal(rows[3].value, '3');
  assert.deepEqual(summarizeSuggestionData(null), []);
});

test('aiErrorMessage maps throttling, disabled, and provider failures', () => {
  assert.match(aiErrorMessage({ status: 429 }), /20 per hour/);
  assert.equal(
    aiErrorMessage({ status: 503, data: { detail: 'AI suggestions are disabled.' } }),
    'AI suggestions are disabled.'
  );
  assert.match(aiErrorMessage({ status: 502 }), /provider is unavailable/i);
  assert.equal(
    aiErrorMessage({ status: 409, data: { detail: 'Already reviewed.' } }),
    'Already reviewed.'
  );
  assert.equal(aiErrorMessage({ status: 400, data: { decision: ['Invalid choice.'] } }), 'Invalid choice.');
  assert.equal(aiErrorMessage({ message: 'Network error' }), 'Network error');
});
