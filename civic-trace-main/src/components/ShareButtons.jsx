import { useEffect, useRef, useState } from 'react';
import { Check, Link2, Share2 } from 'lucide-react';
import {
  buildWhatsAppShareUrl,
  buildXShareUrl,
  copyToClipboard,
} from '../utils/share.js';

/**
 * Share controls for public reports: native share sheet when supported,
 * WhatsApp, X, and copy-link with an accessible status message.
 */
export function ShareButtons({ url = '', title = '', className = '' }) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const timerRef = useRef(null);
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  const whatsappUrl = buildWhatsAppShareUrl(url, title);
  const xUrl = buildXShareUrl(url, title);

  const handleCopy = async () => {
    setCopyFailed(false);
    const ok = await copyToClipboard(url);
    if (ok) {
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2200);
    } else {
      setCopied(false);
      setCopyFailed(true);
    }
  };

  const handleNativeShare = async () => {
    try {
      await navigator.share({ title, url });
    } catch {
      // User dismissed the native share sheet — nothing to do.
    }
  };

  const iconButtonClass =
    'p-2 rounded border border-[#CBD5E1] dark:border-[#30414D] text-[#263746] dark:text-[#A6B4BF] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] hover:border-[#168C83] dark:hover:border-[#35B8A9] inline-flex items-center justify-center transition-colors';

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div
        role="group"
        aria-label="Share this report"
        className="flex flex-wrap items-center gap-2"
      >
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#A6B4BF] inline-flex items-center gap-1">
          <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
          Share
        </span>
        {canNativeShare && (
          <button
            type="button"
            onClick={handleNativeShare}
            aria-label="Share using your device"
            className={iconButtonClass}
          >
            <Share2 className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Share on WhatsApp"
          title="Share on WhatsApp"
          className={`${iconButtonClass} hover:text-[#128C7E] dark:hover:text-[#25D366]`}
        >
          <svg
            viewBox="0 0 24 24"
            className="w-4 h-4"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M12.04 2a9.9 9.9 0 0 0-8.5 14.98L2 22l5.16-1.5A9.9 9.9 0 1 0 12.04 2Zm0 1.8a8.1 8.1 0 1 1-4.13 15.07l-.3-.18-3.06.89.92-2.99-.2-.31A8.1 8.1 0 0 1 12.04 3.8Zm-3.4 3.7c-.18 0-.47.07-.72.34-.25.27-.95.93-.95 2.27 0 1.34.98 2.63 1.11 2.81.14.18 1.9 3.02 4.68 4.12 2.31.91 2.78.73 3.28.68.5-.04 1.61-.66 1.84-1.3.23-.64.23-1.19.16-1.3-.07-.11-.25-.18-.52-.31-.27-.14-1.61-.8-1.86-.89-.25-.09-.43-.14-.61.13-.18.27-.7.9-.86 1.08-.16.18-.32.2-.59.07-.27-.14-1.14-.42-2.17-1.34-.8-.72-1.34-1.6-1.5-1.87-.16-.27-.02-.42.12-.55.12-.12.27-.32.41-.48.14-.16.18-.27.27-.45.09-.18.05-.34-.02-.48-.07-.13-.6-1.48-.84-2.02-.22-.53-.44-.46-.61-.47l-.51-.01Z" />
          </svg>
        </a>
        <a
          href={xUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Share on X"
          title="Share on X"
          className={`${iconButtonClass} hover:text-[#102A43] dark:hover:text-[#F2F6F8]`}
        >
          <svg
            viewBox="0 0 24 24"
            className="w-3.5 h-3.5"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M18.9 2H22l-6.77 7.74L23.2 22h-6.23l-4.88-6.38L6.5 22H3.37l7.24-8.28L2.8 2h6.39l4.41 5.83L18.9 2Zm-1.09 18.1h1.73L7.35 3.8H5.5L17.81 20.1Z" />
          </svg>
        </a>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? 'Report link copied' : 'Copy report link'}
          title="Copy link"
          className={`${iconButtonClass} gap-1.5 px-2.5 text-xs font-semibold ${
            copied
              ? 'border-[#168C83] dark:border-[#35B8A9] text-[#168C83] dark:text-[#35B8A9]'
              : ''
          }`}
        >
          {copied ? (
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{copied ? 'Copied' : 'Copy link'}</span>
        </button>
      </div>
      <span role="status" aria-live="polite" className="block text-[11px] text-[#168C83] dark:text-[#35B8A9] min-h-[1rem]">
        {copied ? 'Link copied to clipboard.' : ''}
        {copyFailed ? (
          <span className="text-red-700 dark:text-red-300">
            Could not copy automatically. Copy the address from your browser bar instead.
          </span>
        ) : null}
      </span>
    </div>
  );
}
