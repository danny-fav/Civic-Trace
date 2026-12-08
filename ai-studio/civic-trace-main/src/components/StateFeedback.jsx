import { AlertCircle, Inbox } from 'lucide-react';

export function EmptyState({ icon: Icon = Inbox, title, description, actionLabel, onAction }) {
  return (
    <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-8 text-center">
      <div className="w-11 h-11 rounded-lg bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D] flex items-center justify-center mx-auto text-[#64748B] dark:text-[#A6B4BF] mb-3">
        <Icon className="w-5 h-5" aria-hidden="true" />
      </div>
      <h3 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">{title}</h3>
      <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#A6B4BF] max-w-md mx-auto">
        {description}
      </p>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex items-center px-4 py-2 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-medium transition-colors"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

export function ErrorBanner({ title = 'Something went wrong', message, onRetry }) {
  return (
    <div
      role="alert"
      className="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-red-700 dark:text-red-300 shrink-0 mt-0.5" />
        <div>
          <h4 className="text-sm font-semibold text-red-800 dark:text-red-200">{title}</h4>
          <p className="text-sm text-red-700 dark:text-red-300 mt-0.5">{message}</p>
        </div>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="px-3 py-1.5 rounded border border-red-300 dark:border-red-700 text-xs font-semibold text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/50 self-start sm:self-auto"
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function LoadingSkeleton({ rows = 3 }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-5 animate-pulse space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="h-3.5 w-32 bg-[#E2E8F0] dark:bg-[#30414D] rounded" />
            <div className="h-5 w-20 bg-[#E2E8F0] dark:bg-[#30414D] rounded" />
          </div>
          <div className="h-4 w-3/4 bg-[#E2E8F0] dark:bg-[#30414D] rounded" />
          <div className="h-3 w-full bg-[#F5F7F8] dark:bg-[#101820] rounded" />
        </div>
      ))}
    </div>
  );
}
