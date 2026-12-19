import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  User,
  Users,
  XCircle,
} from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { ChangePasswordSection } from '../../components/ChangePasswordSection.jsx';
import { ErrorBanner, LoadingSkeleton } from '../../components/StateFeedback.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { authorityReportsApi } from '../../services/civicService.js';
import { mapOrganizationFromApi } from '../../utils/reportApiMapping.js';

const ROLE_LABELS = {
  resident: 'Resident',
  authority: 'Authority staff',
  admin: 'Platform administrator',
};

const APPROVAL_BADGES = {
  approved: {
    label: 'Approved',
    classes:
      'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200',
  },
  pending: {
    label: 'Pending review',
    classes:
      'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200',
  },
  rejected: {
    label: 'Rejected',
    classes:
      'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-200',
  },
};

function resolveRoleLabel(role) {
  if (!role) return 'Unavailable';
  return ROLE_LABELS[role] || role;
}

function resolveStatus(isActive) {
  if (isActive === true) return { label: 'Active', tone: 'active' };
  if (isActive === false) return { label: 'Disabled', tone: 'disabled' };
  return { label: 'Unavailable', tone: 'unknown' };
}

function resolveMemberSince(value) {
  if (!value) return 'Unavailable';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unavailable';
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function resolveOrganizationLabel(currentUser) {
  if (!currentUser) return 'Unavailable';
  const organization = currentUser.organization;
  if (organization === null) return 'Not assigned';
  if (organization === undefined) return 'Unavailable';
  return 'Assigned';
}

function DetailField({ icon: Icon, label, value }) {
  return (
    <div className="flex items-start gap-2.5 text-[#263746] dark:text-[#A6B4BF]">
      <Icon
        className="w-4 h-4 text-[#168C83] dark:text-[#35B8A9] mt-0.5 shrink-0"
        aria-hidden="true"
      />
      <div className="min-w-0">
        <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">{label}</p>
        <p className="font-medium text-[#102A43] dark:text-[#F2F6F8] break-words">
          {value}
        </p>
      </div>
    </div>
  );
}

function OrganizationDetails({ organization }) {
  const approval = APPROVAL_BADGES[organization.approvalStatus] || {
    label: organization.approvalStatus || 'Unavailable',
    classes:
      'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300',
  };

  return (
    <section className="lg:col-span-8 bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] dark:border-[#30414D] pb-5">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-lg bg-[#102A43] dark:bg-[#35B8A9] text-white dark:text-[#101820] flex items-center justify-center shrink-0">
            <Building2 className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-[#102A43] dark:text-[#F2F6F8]">
              {organization.name}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] mt-0.5">
              Verified agency record · Code {organization.code}
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-semibold ${approval.classes}`}
        >
          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
          {approval.label}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
        <DetailField
          icon={MapPin}
          label="State"
          value={organization.state || 'Not provided'}
        />
        <DetailField
          icon={Users}
          label="Authority staff accounts"
          value={
            organization.authorityCount == null
              ? 'Unavailable'
              : String(organization.authorityCount)
          }
        />
        <DetailField
          icon={Mail}
          label="Contact email"
          value={organization.contactEmail || 'Not provided'}
        />
        <DetailField
          icon={Phone}
          label="Contact phone"
          value={organization.contactPhone || 'Not provided'}
        />
        <DetailField
          icon={Building2}
          label="Headquarters"
          value={organization.headquarters || 'Not provided'}
        />
        <DetailField
          icon={Calendar}
          label="Registered"
          value={resolveMemberSince(organization.createdAt)}
        />
      </div>

      <div>
        <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] mb-2">
          Sectors covered
        </p>
        {organization.sectors.length === 0 ? (
          <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
            No sectors listed yet.
          </p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {organization.sectors.map((sector) => (
              <li
                key={sector}
                className="px-2.5 py-1 rounded-full border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-xs font-medium text-[#102A43] dark:text-[#F2F6F8]"
              >
                {sector}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function AuthorityProfilePage() {
  const { currentUser, accessToken } = useAppState();

  const [organization, setOrganization] = useState(null);
  const [orgLoading, setOrgLoading] = useState(true);
  const [orgError, setOrgError] = useState(null);
  const [orgUnassigned, setOrgUnassigned] = useState(false);

  const fetchOrganization = useCallback(async () => {
    setOrgLoading(true);
    setOrgError(null);
    setOrgUnassigned(false);

    try {
      const data = await authorityReportsApi.getOrganization(accessToken);
      setOrganization(mapOrganizationFromApi(data));
    } catch (err) {
      setOrganization(null);
      if (err && (err.status === 403 || err.status === 404)) {
        setOrgUnassigned(true);
      } else {
        setOrgError(err);
      }
    } finally {
      setOrgLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    fetchOrganization();
  }, [fetchOrganization]);

  const email = currentUser?.email || 'Unavailable';
  const roleLabel = resolveRoleLabel(currentUser?.role);
  const status = resolveStatus(currentUser?.is_active);
  const memberSince = resolveMemberSince(currentUser?.created_at);
  const organizationLabel = organization
    ? organization.name
    : orgUnassigned
      ? 'Not assigned'
      : resolveOrganizationLabel(currentUser);

  const StatusIcon =
    status.tone === 'active'
      ? CheckCircle2
      : status.tone === 'disabled'
        ? XCircle
        : AlertCircle;

  const statusBadgeClasses =
    status.tone === 'active'
      ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200'
      : status.tone === 'disabled'
        ? 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-200'
        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300';

  return (
    <DashboardLayout
      roleScope="authority"
      title="Account profile"
      subtitle="Verified information for the signed-in authority account and its agency."
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-[#E2E8F0] dark:border-[#30414D] pb-5">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-lg bg-[#102A43] dark:bg-[#35B8A9] text-white dark:text-[#101820] flex items-center justify-center shrink-0">
                  <User className="w-6 h-6" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                    Account details
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] mt-0.5">
                    Read-only profile for the authenticated account.
                  </p>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-semibold ${statusBadgeClasses}`}
              >
                <StatusIcon className="w-3.5 h-3.5" aria-hidden="true" />
                {status.label}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <DetailField icon={Mail} label="Email" value={email} />
              <DetailField icon={ShieldCheck} label="Role" value={roleLabel} />
              <DetailField icon={Calendar} label="Member since" value={memberSince} />
              <DetailField
                icon={Building2}
                label="Organization"
                value={organizationLabel}
              />
            </div>
          </section>

          {orgLoading && (
            <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-4">
              <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Agency details
              </h2>
              <LoadingSkeleton rows={3} />
            </section>
          )}

          {!orgLoading && orgError && (
            <ErrorBanner
              message={
                orgError.message ||
                'Unable to load your organization details right now.'
              }
              onRetry={fetchOrganization}
            />
          )}

          {!orgLoading && !orgError && orgUnassigned && (
            <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-2">
              <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Agency details
              </h2>
              <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
                Your account is not currently assigned to an organization.
                Contact the platform administrator if this is unexpected.
              </p>
            </section>
          )}

          {!orgLoading && !orgError && !orgUnassigned && organization && (
            <OrganizationDetails organization={organization} />
          )}

          <ChangePasswordSection />
        </div>

        <aside className="lg:col-span-4 bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
            Account access
          </h2>
          <div className="space-y-3 text-sm">
            <div className="p-3.5 rounded bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D]">
              <p className="text-xs font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Profile changes
              </p>
              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] mt-1">
                Email changes are managed by the platform administrator. You
                can change your password from the form on this page.
              </p>
            </div>
            <div className="p-3.5 rounded bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D]">
              <p className="text-xs font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Organization
              </p>
              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] mt-1">
                Organization assignment and details are managed by the platform
                administrator.
              </p>
            </div>
          </div>
        </aside>
      </div>
    </DashboardLayout>
  );
}
