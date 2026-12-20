/**
 * Optional browser error tracking via the Sentry Loader Script.
 *
 * No SDK is bundled and nothing is loaded unless VITE_SENTRY_DSN is set at
 * build time with a valid Sentry SaaS DSN. When enabled, the loader script is
 * keyed by the DSN public key and initializes with sendDefaultPii disabled.
 */

const SENTRY_LOADER_ORIGIN = 'https://js.sentry-cdn.com';

/**
 * Parse a Sentry DSN and return the loader script URL, or null when invalid.
 *
 * A Sentry DSN looks like https://<public-key>@<host>/<project-id>. Only
 * HTTPS Sentry SaaS hosts (sentry.io / *.sentry.io) are supported by the
 * loader script; self-hosted Sentry should bundle @sentry/browser instead.
 *
 * @param {string} dsn
 * @returns {string|null}
 */
export function sentryLoaderUrl(dsn) {
  if (typeof dsn !== 'string' || !dsn.trim()) {
    return null;
  }
  const trimmed = dsn.trim();
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'sentry.io' && !host.endsWith('.sentry.io')) {
    return null;
  }
  if (!parsed.username || !parsed.pathname || parsed.pathname === '/') {
    return null;
  }
  return `${SENTRY_LOADER_ORIGIN}/${encodeURIComponent(parsed.username)}.min.js`;
}

/**
 * Load Sentry (when a valid DSN is provided) and initialize it on load.
 *
 * Safe to call in any environment: returns false and does nothing when the
 * DSN is missing/invalid or DOM APIs are unavailable. Never throws.
 *
 * @param {object} options
 * @param {string} [options.dsn]
 * @param {string} [options.environment]
 * @param {string} [options.release]
 * @param {number} [options.tracesSampleRate]
 * @param {Document} [options.doc]
 * @param {Window} [options.win]
 * @returns {boolean} true when the loader script was scheduled/loaded
 */
export function initErrorTracking({
  dsn,
  environment = 'production',
  release,
  tracesSampleRate = 0,
  doc = typeof document !== 'undefined' ? document : null,
  win = typeof window !== 'undefined' ? window : null,
} = {}) {
  const loaderUrl = sentryLoaderUrl(dsn);
  if (!loaderUrl || !doc || !win) {
    return false;
  }
  if (win.__civictraceErrorTrackingLoaded) {
    return true;
  }
  win.__civictraceErrorTrackingLoaded = true;
  const normalizedDsn = String(dsn).trim();
  const sampleRate = Math.min(1, Math.max(0, Number(tracesSampleRate) || 0));

  try {
    const script = doc.createElement('script');
    script.src = loaderUrl;
    script.crossOrigin = 'anonymous';
    script.async = true;
    script.onload = () => {
      const sentry = win.Sentry;
      if (!sentry || typeof sentry.init !== 'function') {
        return;
      }
      const initialize = () => {
        sentry.init({
          dsn: normalizedDsn,
          environment: environment || 'production',
          ...(release ? { release } : {}),
          tracesSampleRate: sampleRate,
          sendDefaultPii: false,
        });
      };
      if (typeof sentry.onLoad === 'function') {
        sentry.onLoad(initialize);
      } else {
        initialize();
      }
    };
    script.onerror = () => {};
    (doc.head || doc.documentElement).appendChild(script);
    return true;
  } catch {
    win.__civictraceErrorTrackingLoaded = false;
    return false;
  }
}
