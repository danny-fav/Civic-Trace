import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTrendBars,
  extractFilenameFromDisposition,
  formatCount,
  formatHoursCompact,
  formatMonthLabel,
  formatPercent,
  normalizeAnalytics,
} from './analytics.js';

test('formatHoursCompact renders minutes, hours, and days', () => {
  assert.equal(formatHoursCompact(null), '—');
  assert.equal(formatHoursCompact(undefined), '—');
  assert.equal(formatHoursCompact('nope'), '—');
  assert.equal(formatHoursCompact(-2), '—');
  assert.equal(formatHoursCompact(0.5), '30m');
  assert.equal(formatHoursCompact(0), '1m');
  assert.equal(formatHoursCompact(4), '4h');
  assert.equal(formatHoursCompact(23.6), '24h');
  assert.equal(formatHoursCompact(24), '1d');
  assert.equal(formatHoursCompact(30), '1d 6h');
  assert.equal(formatHoursCompact(48), '2d');
});

test('formatPercent and formatCount handle missing values safely', () => {
  assert.equal(formatPercent(null), '—');
  assert.equal(formatPercent(40), '40%');
  assert.equal(formatPercent(66.666, 1), '66.7%');
  assert.equal(formatPercent('abc'), '—');
  assert.equal(formatCount(1234), '1,234');
  assert.equal(formatCount(undefined), '0');
});

test('formatMonthLabel converts YYYY-MM to short month label', () => {
  assert.equal(formatMonthLabel('2026-12'), 'Dec 2026');
  assert.equal(formatMonthLabel('2026-01'), 'Jan 2026');
  assert.equal(formatMonthLabel('bad'), 'bad');
  assert.equal(formatMonthLabel(null), '');
  assert.equal(formatMonthLabel('2026-13'), '2026-13');
});

test('normalizeAnalytics fills defaults for missing payloads', () => {
  const empty = normalizeAnalytics(null);
  assert.equal(empty.totals.total, 0);
  assert.equal(empty.sla.breach_total, 0);
  assert.equal(empty.sla.met_rate, null);
  assert.equal(empty.resolution_time.average_hours, null);
  assert.deepEqual(empty.trends, []);
  assert.deepEqual(empty.hotspots, { states: [], lgas: [] });
  assert.deepEqual(empty.category_counts, []);
});

test('normalizeAnalytics preserves backend values and maps trend labels', () => {
  const result = normalizeAnalytics({
    generated_at: '2026-12-19T10:00:00Z',
    scope: 'organization',
    organization: { id: 3, name: 'Lagos Works', code: 'LGW' },
    totals: { total: 10, open: 4, resolved: 5, rejected: 1, resolution_rate: 50, total_supporters: 22 },
    resolution_time: { resolved_count: 5, average_hours: 18.5, median_hours: 12 },
    sla: { met: 3, breached: 2, overdue: 1, at_risk: 1, on_track: 2, closed: 1, tracked: 8, met_rate: 60 },
    trends: [{ month: '2026-12', created: 4, resolved: 2 }],
    hotspots: {
      states: [{ state: 'Lagos State', count: 6, open: 3, resolved: 3 }],
      lgas: [{ state: 'Lagos State', lga: 'Ikeja', count: 4, open: 2, resolved: 2 }],
    },
    category_counts: [
      { category: 'Roads', slug: 'roads', count: 5, resolved: 2, open: 3, average_hours: 20.25 },
    ],
  });

  assert.equal(result.scope, 'organization');
  assert.equal(result.organization.code, 'LGW');
  assert.equal(result.totals.total, 10);
  assert.equal(result.sla.breach_total, 3);
  assert.equal(result.sla.met_rate, 60);
  assert.equal(result.trends[0].label, 'Dec 2026');
  assert.equal(result.hotspots.lgas[0].lga, 'Ikeja');
  assert.equal(result.category_counts[0].average_hours, 20.25);
  assert.equal(result.resolution_time.median_hours, 12);
});

test('buildTrendBars scales both series against the shared peak', () => {
  const bars = buildTrendBars([
    { month: '2026-11', label: 'Nov 2026', created: 10, resolved: 5 },
    { month: '2026-12', label: 'Dec 2026', created: 0, resolved: 0 },
  ]);
  assert.equal(bars[0].peak, 10);
  assert.equal(bars[0].createdPct, 100);
  assert.equal(bars[0].resolvedPct, 50);
  assert.equal(bars[1].createdPct, 0);
  assert.equal(bars[1].resolvedPct, 0);

  const empty = buildTrendBars(null);
  assert.deepEqual(empty, []);
});

test('extractFilenameFromDisposition supports quoted, plain, and RFC 5987', () => {
  assert.equal(
    extractFilenameFromDisposition('attachment; filename="civictrace-reports-20261219.csv"'),
    'civictrace-reports-20261219.csv'
  );
  assert.equal(
    extractFilenameFromDisposition('attachment; filename=ORGA-reports.csv'),
    'ORGA-reports.csv'
  );
  assert.equal(
    extractFilenameFromDisposition("attachment; filename*=UTF-8''my%20file.csv"),
    'my file.csv'
  );
  assert.equal(extractFilenameFromDisposition(null, 'fallback.csv'), 'fallback.csv');
  assert.equal(
    extractFilenameFromDisposition('attachment; filename="../../evil.csv"'),
    '.._.._evil.csv'
  );
});
