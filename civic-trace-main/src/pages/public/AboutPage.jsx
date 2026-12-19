import { Link } from 'react-router-dom';
import { REPORT_STATUSES, ISSUE_CATEGORIES } from '../../utils/civicConstants.js';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { buildPageSeo } from '../../utils/seo.js';
import { useDocumentSeo } from '../../hooks/useDocumentSeo.js';

const ABOUT_SEO = buildPageSeo({
  title: 'About CivicTrace',
  description:
    'How CivicTrace helps Nigerian residents report infrastructure issues, corroborate local priorities, and follow authority resolution transparency.',
  path: '/about',
});

export function AboutPage() {
  useDocumentSeo(ABOUT_SEO);
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-10">
      <div className="space-y-3 pb-6 border-b border-[#E2E8F0] dark:border-[#30414D]">
        <h1 className="text-3xl font-bold text-[#102A43] dark:text-[#F2F6F8] tracking-tight">
          About CivicTrace
        </h1>
        <p className="text-base text-[#263746] dark:text-[#A6B4BF] max-w-3xl leading-relaxed">
          CivicTrace is a Nigeria-focused civic technology platform designed to make public
          infrastructure reporting transparent, verifiable, and easy to follow from submission to
          documented resolution.
        </p>
      </div>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-3">
          <h2 className="text-lg font-semibold text-[#102A43] dark:text-[#F2F6F8]">
            Supported issue categories
          </h2>
          <ul className="space-y-2 text-sm text-[#263746] dark:text-[#A6B4BF]">
            {ISSUE_CATEGORIES.map((cat) => (
              <li key={cat.id} className="pb-2 border-b border-[#E2E8F0] dark:border-[#30414D] last:border-0 last:pb-0">
                <strong className="text-[#102A43] dark:text-[#F2F6F8] block">{cat.label}</strong>
                <span className="text-xs text-[#64748B] dark:text-[#A6B4BF]">{cat.description}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-3">
          <h2 className="text-lg font-semibold text-[#102A43] dark:text-[#F2F6F8]">
            Consistent report lifecycle
          </h2>
          <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
            Every report uses the same seven-stage status model across public, resident, authority,
            and administration views.
          </p>
          <div className="flex flex-wrap gap-2 pt-2">
            {REPORT_STATUSES.map((status) => (
              <StatusBadge key={status} status={status} size="md" />
            ))}
          </div>
        </div>
      </section>

      <section
        id="privacy"
        className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-3"
      >
        <h2 className="text-lg font-semibold text-[#102A43] dark:text-[#F2F6F8]">
          Privacy &amp; Terms (NDPR Alignment)
        </h2>
        <p className="text-sm text-[#263746] dark:text-[#A6B4BF] leading-relaxed">
          Private resident contact information is never exposed on public report listings. Only
          approved government agencies and platform administrators access operational contact channels
          needed for verification and resolution follow-up.
        </p>
      </section>

      <section
        id="contact"
        className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div>
          <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
            Ready to report an issue in your area?
          </h2>
          <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] mt-0.5">
            Contact desk: support@civictrace.ng
          </p>
        </div>
        <Link
          to="/reports/new"
          className="px-4 py-2 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold text-center"
        >
          Report an issue
        </Link>
      </section>
    </div>
  );
}
