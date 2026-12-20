import { useEffect } from 'react';
import { applyDocumentSeo, restoreDocumentSeo } from '../utils/seo.js';

/**
 * Apply page-specific SEO and social metadata while the component is
 * mounted, restoring the previous values on unmount/route change.
 *
 * Pass a memoized/stable `seo` object from `buildPageSeo` or
 * `buildReportSeo`; pass `null` to skip updating.
 */
export function useDocumentSeo(seo) {
  const title = seo?.title || '';
  const description = seo?.description || '';
  const path = seo?.path || '';
  const type = seo?.type || 'website';

  useEffect(() => {
    if (!seo || typeof document === 'undefined') return undefined;
    const origin =
      typeof window !== 'undefined' && window.location
        ? window.location.origin
        : '';
    const changed = applyDocumentSeo(
      { title, description, path, type },
      document,
      origin
    );
    return () => {
      restoreDocumentSeo(changed, document);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, description, path, type]);
}
