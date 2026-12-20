import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

/**
 * Shows a small status strip when the browser goes offline. Combined with
 * the service worker's cached app shell, low-bandwidth users can still see
 * the interface and previously cached data while connectivity returns.
 */
export function OfflineBanner() {
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => setIsOffline(false);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="sticky top-16 z-30 w-full bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-100 border-b border-amber-300 dark:border-amber-800 px-4 py-2 text-xs font-medium flex items-center justify-center gap-2"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>
        You are offline. Cached screens remain available; new reports and updates will sync when
        you reconnect.
      </span>
    </div>
  );
}
