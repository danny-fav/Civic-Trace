/**
 * Share link builders and clipboard helper for public report pages.
 */

/** Strip a trailing slash so share URLs stay canonical. */
export function normalizeShareOrigin(origin = '') {
  if (typeof origin !== 'string') return '';
  return origin.trim().replace(/\/+$/, '');
}

/** Build the absolute (when origin is known) public URL for a report. */
export function buildReportShareUrl(reportId, origin = '') {
  const base = normalizeShareOrigin(origin);
  const path = `/reports/${encodeURIComponent(String(reportId))}`;
  return base ? `${base}${path}` : path;
}

/** Combine report title and URL into a shareable message. */
export function buildShareText(title, url) {
  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  const cleanUrl = typeof url === 'string' ? url.trim() : '';
  if (cleanTitle && cleanUrl) return `${cleanTitle} — ${cleanUrl}`;
  return cleanTitle || cleanUrl;
}

/** WhatsApp click-to-chat share link. */
export function buildWhatsAppShareUrl(url, title = '') {
  return `https://wa.me/?text=${encodeURIComponent(buildShareText(title, url))}`;
}

/** X (Twitter) intent link. */
export function buildXShareUrl(url, title = '') {
  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  const params = new URLSearchParams();
  if (cleanTitle) params.set('text', cleanTitle);
  params.set('url', url || '');
  return `https://x.com/intent/post?${params.toString()}`;
}

/**
 * Copy text to the clipboard using the async Clipboard API when available,
 * falling back to a temporary textarea + execCommand for older browsers.
 * Returns true on success, false otherwise (never throws).
 */
export async function copyToClipboard(text, env = {}) {
  if (typeof text !== 'string' || text.length === 0) return false;
  const nav = env.navigator ?? (typeof navigator !== 'undefined' ? navigator : null);
  const doc = env.document ?? (typeof document !== 'undefined' ? document : null);

  try {
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Permission denied / insecure context: try the legacy fallback below.
  }

  if (!doc || typeof doc.createElement !== 'function' || !doc.body) return false;
  try {
    const textarea = doc.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    doc.body.appendChild(textarea);
    textarea.select();
    const ok =
      typeof doc.execCommand === 'function' ? doc.execCommand('copy') : false;
    doc.body.removeChild(textarea);
    return Boolean(ok);
  } catch {
    return false;
  }
}
