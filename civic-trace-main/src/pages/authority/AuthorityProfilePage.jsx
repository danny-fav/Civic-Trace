import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  Mail,
  ShieldCheck,
  User,
  XCircle,
} from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';

const ROLE_LABELS = {
  resident: 'Resident',
  authority: 'Authority staff',
  admin: 'Platform administrator',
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
      <div>
        <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">{label}</p>
        <p className="font-medium text-[#102A43] dark:text-[#F2F6F8] break-words">
          {value}
        </p>
      </div>
    </div>
  );
}

export function AuthorityProfilePage() {
  const { currentUser } = useAppState();

  const email = currentUser?.email || 'Unavailable';
  const roleLabel = resolveRoleLabel(currentUser?.role);
  const status = resolveStatus(currentUser?.is_active);
  const memberSince = resolveMemberSince(currentUser?.created_at);
  const organizationLabel = resolveOrganizationLabel(currentUser);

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
      subtitle="Verified information for the signed-in authority account."
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-8 bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-6">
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
                Email and password changes are managed by the platform
                administrator.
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