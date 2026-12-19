/**
 * SEO / social meta builders and DOM application helper.
 *
 * Report pages update document.title, meta description, Open Graph and
 * Twitter card tags so shared links show the report's own title and summary.
 */

export const SITE_NAME = 'CivicTrace';
export const SITE_TAGLINE = 'Your community. Your voice. Visible change.';
export const DEFAULT_DESCRIPTION =
  'Nigeria-focused civic technology platform helping residents report infrastructure issues, discover public reports, and track authority resolution.';

/** Trim text to a clean meta-description length without cutting mid-word. */
export function truncateText(text, maxLength = 155) {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= maxLength) return clean;
  const slice = clean.slice(0, Math.max(1, maxLength - 1));
  const lastSpace = slice.lastIndexOf(' ');
  const base = lastSpace > Math.floor(maxLength * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${base.trimEnd()}…`;
}

function normalizePath(path = '/') {
  if (typeof path !== 'string' || !path.trim()) return '/';
  const trimmed = path.trim();
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/** Build SEO metadata for a generic static page. */
export function buildPageSeo({ title, description = DEFAULT_DESCRIPTION, path = '/', type = 'website' } = {}) {
  const cleanTitle = typeof title === 'string' && title.trim() ? title.trim() : SITE_NAME;
  const fullTitle =
    cleanTitle === SITE_NAME || cleanTitle.includes(SITE_NAME)
      ? cleanTitle
      : `${cleanTitle} | ${SITE_NAME}`;
  return {
    title: fullTitle,
    description: truncateText(description || DEFAULT_DESCRIPTION, 160),
    path: normalizePath(path),
    type,
  };
}

/** Build dynamic SEO metadata for a public report detail page. */
export function buildReportSeo(report) {
  if (!report || typeof report !== 'object') {
    return buildPageSeo({ title: 'Report details', path: '/reports' });
  }
  const reference = report.reference ? String(report.reference) : '';
  const heading = report.title ? String(report.title) : 'Civic report';
  const title = reference ? `${heading} (${reference}) | ${SITE_NAME}` : `${heading} | ${SITE_NAME}`;
  const summaryParts = [];
  if (report.category) summaryParts.push(report.category);
  if (report.lga || report.state) {
    summaryParts.push([report.lga, report.state].filter(Boolean).join(', '));
  }
  const summary = summaryParts.length ? `${summaryParts.join(' · ')} — ` : '';
  const description = truncateText(
    report.description ? `${summary}${report.description}` : `${heading} on ${SITE_NAME}.`,
    160
  );
  return {
    title,
    description: description || DEFAULT_DESCRIPTION,
    path: normalizePath(`/reports/${report.id ?? ''}`),
    type: 'article',
  };
}

/** Build the list of meta tag descriptors to upsert for a page. */
export function buildMetaEntries(seo, origin = '') {
  const safe = seo || {};
  const base = normalizeShareOriginLoose(origin);
  const fullUrl = base ? `${base}${safe.path || '/'}` : safe.path || '/';
  return [
    { attr: 'name', key: 'description', content: safe.description || DEFAULT_DESCRIPTION },
    { attr: 'property', key: 'og:title', content: safe.title || SITE_NAME },
    { attr: 'property', key: 'og:description', content: safe.description || DEFAULT_DESCRIPTION },
    { attr: 'property', key: 'og:type', content: safe.type || 'website' },
    { attr: 'property', key: 'og:url', content: fullUrl },
    { attr: 'property', key: 'og:site_name', content: SITE_NAME },
    { attr: 'name', key: 'twitter:card', content: 'summary_large_image' },
    { attr: 'name', key: 'twitter:title', content: safe.title || SITE_NAME },
    { attr: 'name', key: 'twitter:description', content: safe.description || DEFAULT_DESCRIPTION },
  ];
}

function normalizeShareOriginLoose(origin) {
  return typeof origin === 'string' ? origin.trim().replace(/\/+$/, '') : '';
}

/**
 * Apply SEO metadata to a document. Returns a rollback list so route hooks
 * can restore the previous page's metadata on unmount.
 */
export function applyDocumentSeo(seo, doc = document, origin = '') {
  if (!doc || !doc.head || typeof doc.createElement !== 'function') return [];
  const changed = [];
  if (typeof doc.title === 'string' || doc.title === '') {
    changed.push({ tag: 'title', previous: doc.title });
    doc.title = seo?.title || SITE_NAME;
  }

  for (const entry of buildMetaEntries(seo, origin)) {
    let element = doc.head.querySelector(`meta[${entry.attr}="${entry.key}"]`);
    const previous = element ? element.getAttribute('content') : null;
    if (!element) {
      element = doc.createElement('meta');
      element.setAttribute(entry.attr, entry.key);
      doc.head.appendChild(element);
    }
    element.setAttribute('content', entry.content);
    changed.push({ tag: 'meta', attr: entry.attr, key: entry.key, previous });
  }

  const canonicalHref = origin
    ? `${normalizeShareOriginLoose(origin)}${seo?.path || '/'}`
    : seo?.path || '/';
  let canonical = doc.head.querySelector('link[rel="canonical"]');
  const previousCanonical = canonical ? canonical.getAttribute('href') : null;
  if (!canonical) {
    canonical = doc.createElement('link');
    canonical.setAttribute('rel', 'canonical');
    doc.head.appendChild(canonical);
  }
  canonical.setAttribute('href', canonicalHref);
  changed.push({ tag: 'link', attr: 'rel', key: 'canonical', previous: previousCanonical });

  return changed;
}

/** Restore metadata captured by applyDocumentSeo. */
export function restoreDocumentSeo(changed = [], doc = document) {
  if (!doc || !Array.isArray(changed)) return;
  for (const entry of changed) {
    if (entry.tag === 'title') {
      doc.title = entry.previous ?? SITE_NAME;
    } else if (entry.tag === 'meta') {
      const element = doc.head?.querySelector(`meta[${entry.attr}="${entry.key}"]`);
      if (!element) continue;
      if (entry.previous === null) element.remove();
      else element.setAttribute('content', entry.previous);
    } else if (entry.tag === 'link') {
      const element = doc.head?.querySelector(`link[${entry.attr}="${entry.key}"]`);
      if (!element) continue;
      if (entry.previous === null) element.remove();
      else element.setAttribute('href', entry.previous);
    }
  }
}
