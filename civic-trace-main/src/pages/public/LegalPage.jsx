import { Link, useParams } from 'react-router-dom';
import { useDocumentSeo } from '../../hooks/useDocumentSeo.js';
import { buildPageSeo } from '../../utils/seo.js';

const LEGAL_CONTENT = {
  terms: {
    title: 'Terms of Use',
    eyebrow: 'CivicTrace platform terms',
    sections: [
      ['1. Acceptance', 'By creating an account or using CivicTrace, you agree to these Terms and applicable Nigerian law. If you do not agree, do not use the platform.'],
      ['2. Permitted use', 'CivicTrace may be used to report public infrastructure concerns, support credible reports, and follow official updates. Do not use it to harass, threaten, deceive, impersonate, or expose private personal information.'],
      ['3. Report accuracy', 'Reports should be factual and relevant to the location described. Do not submit false reports, repeated duplicates, or harmful or unlawful images. CivicTrace may moderate content to protect users and platform integrity.'],
      ['4. Accounts', 'You are responsible for safeguarding account credentials and for activity performed through your account. CivicTrace may suspend accounts for serious or repeated violations.'],
      ['5. Authority actions', 'Authority users are responsible for keeping report statuses and resolution information accurate. Status updates do not constitute a legal decision or guarantee of funding, investigation, or completion.'],
      ['6. Availability', 'The platform is provided on a best-efforts basis. Features, reports, agencies, and services may change or become unavailable without notice.'],
      ['7. Contact', 'Questions about these Terms can be sent to support@civictrace.ng.'],
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    eyebrow: 'How CivicTrace handles information',
    sections: [
      ['1. Information we collect', 'We process account information, submitted report details, locations, photos, comments, support actions, notifications, and security logs needed to operate CivicTrace.'],
      ['2. Public information', 'Report titles, descriptions, selected locations, categories, status updates, and attached public evidence may be visible to other users. Private account credentials and exact sensitive contact details are not intentionally published.'],
      ['3. Legal and operational use', 'Information may be used to verify reports, prevent abuse, assign reports to authorities, communicate updates, improve safety, comply with law, and maintain platform records.'],
      ['4. Data sharing', 'Public report information is shared through the platform. Operational details may be shared with the relevant verified agency or platform administrator. We do not sell personal information.'],
      ['5. Security', 'CivicTrace uses access controls, encrypted transport where deployed, validation, audit records, and restricted administrative permissions. No system can guarantee absolute security.'],
      ['6. Retention and deletion', 'Account and report records are retained for operational, legal, and audit purposes. Requests concerning access or deletion can be sent to privacy@civictrace.ng.'],
      ['7. Nigeria Data Protection', 'CivicTrace processes personal data consistently with applicable Nigeria Data Protection Act requirements, including purpose limitation, data minimisation, access control, and accountability.'],
    ],
  },
  cookies: {
    title: 'Cookie & Storage Policy',
    eyebrow: 'Browser and session storage',
    sections: [
      ['1. Essential cookies', 'CivicTrace uses essential session and security cookies, including refresh authentication and CSRF protection, to keep accounts secure.'],
      ['2. Local preferences', 'Theme and interface preferences may be stored in browser local storage. These preferences are not used to identify you for advertising.'],
      ['3. Analytics', 'Optional analytics or error-reporting integrations, when configured, must be limited to operational and reliability purposes and should not replace essential cookies.'],
      ['4. Controls', 'You can control cookies through browser settings. Blocking essential authentication cookies may prevent sign-in or protected features from working.'],
    ],
  },
  accessibility: {
    title: 'Accessibility Statement',
    eyebrow: 'Inclusive access commitment',
    sections: [
      ['1. Commitment', 'CivicTrace aims to provide usable experiences for residents and officials using keyboard, screen reader, mobile, and reduced-capability devices.'],
      ['2. Current support', 'The interface provides semantic headings, form labels, visible focus states, status alerts, mobile layouts, and dark/light theme support.'],
      ['3. Known limitations', 'Map-based features may depend on browser location and network access. External map tiles and third-party providers may impose additional accessibility limitations.'],
      ['4. Feedback', 'Report accessibility barriers to support@civictrace.ng and include the page, device, browser, and assistive technology used.'],
    ],
  },
};

export function LegalPage() {
  const { document: documentKey } = useParams();
  const content = LEGAL_CONTENT[documentKey] || LEGAL_CONTENT.terms;

  useDocumentSeo(buildPageSeo({
    title: content.title,
    description: `${content.title} for CivicTrace users and agencies.`,
    path: `/legal/${documentKey || 'terms'}`,
  }));

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
      <header className="border-b border-[#E2E8F0] pb-6 dark:border-[#30414D]">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#168C83] dark:text-[#35B8A9]">
          {content.eyebrow}
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#102A43] dark:text-[#F2F6F8]">
          {content.title}
        </h1>
        <p className="mt-2 text-sm text-[#64748B] dark:text-[#A6B4BF]">
          Effective: 20 December 2026
        </p>
      </header>

      <div className="mt-8 space-y-6">
        {content.sections.map(([heading, text]) => (
          <section key={heading}>
            <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
              {heading}
            </h2>
            <p className="mt-2 text-sm leading-7 text-[#263746] dark:text-[#A6B4BF]">
              {text}
            </p>
          </section>
        ))}
      </div>

      <div className="mt-10 flex flex-wrap gap-3 border-t border-[#E2E8F0] pt-6 dark:border-[#30414D]">
        <Link to="/legal/terms" className="text-sm font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline">Terms</Link>
        <Link to="/legal/privacy" className="text-sm font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline">Privacy</Link>
        <Link to="/legal/cookies" className="text-sm font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline">Cookies</Link>
        <Link to="/legal/accessibility" className="text-sm font-semibold text-[#168C83] dark:text-[#35B8A9] hover:underline">Accessibility</Link>
      </div>
    </div>
  );
}
