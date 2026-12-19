import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMetaEntries,
  buildPageSeo,
  buildReportSeo,
  truncateText,
} from './seo.js';

test('truncateText collapses whitespace and truncates on word boundaries', () => {
  assert.equal(truncateText('  Hello   world  '), 'Hello world');
  assert.equal(truncateText('short', 20), 'short');
  const long = 'word '.repeat(50);
  const result = truncateText(long, 40);
  assert.ok(result.length <= 40);
  assert.ok(result.endsWith('…'));
  assert.ok(!result.includes('  '));
  assert.equal(truncateText(null, 10), '');
});

test('buildPageSeo appends site name and normalizes path', () => {
  const seo = buildPageSeo({ title: 'Explore reports', description: 'Browse reports', path: 'reports' });
  assert.equal(seo.title, 'Explore reports | CivicTrace');
  assert.equal(seo.path, '/reports');
  assert.equal(seo.type, 'website');
  assert.equal(seo.description, 'Browse reports');

  const alreadyBranded = buildPageSeo({ title: 'CivicTrace' });
  assert.equal(alreadyBranded.title, 'CivicTrace');
  assert.equal(alreadyBranded.path, '/');
});

test('buildReportSeo creates article metadata with reference and summary', () => {
  const seo = buildReportSeo({
    id: 9,
    reference: 'CT-2026-0009',
    title: 'Broken drain flooding Allen Avenue',
    description: 'Flood water has covered the road for a week and is damaging shops.',
    category: 'Water & drainage',
    lga: 'Ikeja',
    state: 'Lagos State',
  });
  assert.equal(seo.title, 'Broken drain flooding Allen Avenue (CT-2026-0009) | CivicTrace');
  assert.equal(seo.path, '/reports/9');
  assert.equal(seo.type, 'article');
  assert.ok(seo.description.startsWith('Water & drainage · Ikeja, Lagos State — '));
  assert.ok(seo.description.length <= 160);
});

test('buildReportSeo handles missing reports gracefully', () => {
  const seo = buildReportSeo(null);
  assert.equal(seo.title, 'Report details | CivicTrace');
  assert.equal(seo.path, '/reports');
  assert.equal(seo.type, 'website');
});

test('buildMetaEntries includes descriptions, OG, Twitter, and absolute URL', () => {
  const seo = buildPageSeo({ title: 'Explore', description: 'Find reports', path: '/reports' });
  const entries = buildMetaEntries(seo, 'https://civictrace.ng/');
  const byKey = Object.fromEntries(entries.map((entry) => [entry.key, entry.content]));
  assert.equal(byKey.description, 'Find reports');
  assert.equal(byKey['og:title'], 'Explore | CivicTrace');
  assert.equal(byKey['og:type'], 'website');
  assert.equal(byKey['og:url'], 'https://civictrace.ng/reports');
  assert.equal(byKey['og:site_name'], 'CivicTrace');
  assert.equal(byKey['twitter:card'], 'summary_large_image');
  assert.equal(byKey['twitter:title'], 'Explore | CivicTrace');
  assert.equal(byKey['twitter:description'], 'Find reports');
});
