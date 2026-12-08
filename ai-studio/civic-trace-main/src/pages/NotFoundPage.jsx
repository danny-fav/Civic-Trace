import { Link } from 'react-router-dom';
import { ArrowLeft, Compass } from 'lucide-react';

export function NotFoundPage() {
  return (
    <div className="max-w-xl mx-auto px-4 py-20 text-center space-y-5">
      <div className="w-12 h-12 rounded-lg bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] flex items-center justify-center mx-auto text-[#168C83] dark:text-[#35B8A9]">
        <Compass className="w-6 h-6" aria-hidden="true" />
      </div>
      <div className="space-y-2">
        <p className="text-xs font-mono font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#A6B4BF]">
          Error 404
        </p>
        <h1 className="text-2xl font-bold text-[#102A43] dark:text-[#F2F6F8]">
          Page not found
        </h1>
        <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
          The CivicTrace link you followed may have moved or does not exist in this demonstration registry.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Return home</span>
        </Link>
        <Link
          to="/reports"
          className="px-4 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#192630] text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]"
        >
          Explore reports
        </Link>
      </div>
    </div>
  );
}
