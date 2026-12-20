import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import { initErrorTracking } from './utils/errorReporting.js';

// Optional browser error tracking (production builds only, no-op unless
// VITE_SENTRY_DSN is a valid https Sentry SaaS DSN). Runs before React mounts
// so early render errors are captured by the loader script's global handlers.
if (import.meta.env.PROD) {
  initErrorTracking({
    dsn: import.meta.env.VITE_SENTRY_DSN,
    environment: 'production',
    release: import.meta.env.VITE_APP_VERSION
      ? `civictrace-web@${import.meta.env.VITE_APP_VERSION}`
      : undefined,
    tracesSampleRate: Number(import.meta.env.VITE_SENTRY_TRACES_SAMPLE_RATE || 0),
  });
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Register the offline app-shell service worker in production builds only
// (dev mode keeps hot reloading free of cached responses).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Registration failures are non-fatal; the app remains fully usable online.
    });
  });
}
