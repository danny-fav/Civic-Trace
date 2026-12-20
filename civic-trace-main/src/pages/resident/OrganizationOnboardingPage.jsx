import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  Send,
} from 'lucide-react';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { ErrorBanner, LoadingSkeleton } from '../../components/StateFeedback.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { onboardingApi } from '../../services/civicService.js';
import { NIGERIAN_STATES } from '../../utils/civicConstants.js';

const STATUS_STYLES = {
  pending:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
  approved:
    'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800',
  rejected:
    'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
};

function statusClass(status) {
  return STATUS_STYLES[status] || STATUS_STYLES.pending;
}

function extractServerErrors(err) {
  const data = err?.data;
  if (!data || typeof data !== 'object') return { general: 'Request failed. Please try again.' };
  const fieldErrors = {};
  let general = null;
  for (const [key, value] of Object.entries(data)) {
    const message = Array.isArray(value) ? value[0] : value;
    if (typeof message !== 'string') continue;
    if (key === 'detail' || key === 'non_field_errors') general = message;
    else fieldErrors[key] = message;
  }
  return { ...fieldErrors, ...(general ? { general } : {}) };
}

function validateNewOrgForm(form, stateObj) {
  const errors = {};
  if (form.name.trim().length < 2) errors.name = 'Enter the organization name.';
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,49}$/.test(form.code.trim())) {
    errors.code = 'Code must be 2-50 letters, numbers, hyphens, or underscores.';
  }
  if (!stateObj) errors.state = 'Select a supported state.';
  const sectors = form.sectors
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (sectors.length === 0) errors.sectors = 'List at least one sector.';
  if (new Set(sectors).size !== sectors.length) {
    errors.sectors = 'Duplicate sectors are not allowed.';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contactEmail.trim())) {
    errors.contact_email = 'Enter a valid contact email address.';
  }
  if (!/^[0-9+()\-\s]{7,30}$/.test(form.contactPhone.trim())) {
    errors.contact_phone = 'Enter a valid contact phone number.';
  }
  return errors;
}

export function OrganizationOnboardingPage() {
  const { accessToken } = useAppState();

  const [approvedOrgs, setApprovedOrgs] = useState([]);
  const [approvedLoading, setApprovedLoading] = useState(true);
  const [approvedError, setApprovedError] = useState(null);

  const [mine, setMine] = useState({ organization_requests: [], claim_requests: [] });
  const [mineLoading, setMineLoading] = useState(true);
  const [mineError, setMineError] = useState(null);

  const [newForm, setNewForm] = useState({
    name: '',
    code: '',
    state: NIGERIAN_STATES[0].name,
    sectors: '',
    contactEmail: '',
    contactPhone: '',
    headquarters: '',
  });
  const [newErrors, setNewErrors] = useState({});
  const [newSubmitting, setNewSubmitting] = useState(false);
  const [newSuccess, setNewSuccess] = useState(null);

  const [claimOrgId, setClaimOrgId] = useState('');
  const [claimMessage, setClaimMessage] = useState('');
  const [claimErrors, setClaimErrors] = useState({});
  const [claimSubmitting, setClaimSubmitting] = useState(false);
  const [claimSuccess, setClaimSuccess] = useState(null);

  const fetchApproved = useCallback(async () => {
    setApprovedLoading(true);
    setApprovedError(null);
    try {
      const data = await onboardingApi.approvedOrganizations();
      setApprovedOrgs(Array.isArray(data) ? data : []);
    } catch (err) {
      setApprovedError(err.message || 'Unable to load approved organizations.');
    } finally {
      setApprovedLoading(false);
    }
  }, []);

  const fetchMine = useCallback(async () => {
    if (!accessToken) return;
    setMineLoading(true);
    setMineError(null);
    try {
      const data = await onboardingApi.mine(accessToken);
      setMine({
        organization_requests: data?.organization_requests || [],
        claim_requests: data?.claim_requests || [],
      });
    } catch (err) {
      setMineError(err.message || 'Unable to load your onboarding requests.');
    } finally {
      setMineLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    fetchApproved();
  }, [fetchApproved]);

  useEffect(() => {
    fetchMine();
  }, [fetchMine]);

  const selectedStateObj = NIGERIAN_STATES.find((st) => st.name === newForm.state);

  const handleNewChange = (field, value) => {
    setNewForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleNewSubmit = async (e) => {
    e.preventDefault();
    setNewSuccess(null);
    const errors = validateNewOrgForm(newForm, selectedStateObj);
    if (Object.keys(errors).length > 0) {
      setNewErrors(errors);
      return;
    }
    setNewErrors({});
    setNewSubmitting(true);
    try {
      const sectors = newForm.sectors
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
      await onboardingApi.submit(
        {
          mode: 'new',
          name: newForm.name.trim(),
          code: newForm.code.trim().toUpperCase(),
          state: newForm.state,
          sectors,
          contact_email: newForm.contactEmail.trim(),
          contact_phone: newForm.contactPhone.trim(),
          headquarters: newForm.headquarters.trim(),
        },
        accessToken
      );
      setNewForm({
        name: '',
        code: '',
        state: NIGERIAN_STATES[0].name,
        sectors: '',
        contactEmail: '',
        contactPhone: '',
        headquarters: '',
      });
      setNewSuccess('Organization request submitted for administrator review.');
      fetchMine();
    } catch (err) {
      setNewErrors({
        ...extractServerErrors(err),
        ...(err?.status === 403
          ? { general: 'Platform administrators manage organizations directly.' }
          : {}),
      });
    } finally {
      setNewSubmitting(false);
    }
  };

  const handleClaimSubmit = async (e) => {
    e.preventDefault();
    setClaimSuccess(null);
    if (!claimOrgId) {
      setClaimErrors({ organization: 'Select an approved organization to claim.' });
      return;
    }
    setClaimErrors({});
    setClaimSubmitting(true);
    try {
      await onboardingApi.submit(
        {
          mode: 'claim',
          organization: Number(claimOrgId),
          message: claimMessage.trim(),
        },
        accessToken
      );
      setClaimOrgId('');
      setClaimMessage('');
      setClaimSuccess('Claim request submitted for administrator review.');
      fetchMine();
    } catch (err) {
      setClaimErrors(extractServerErrors(err));
    } finally {
      setClaimSubmitting(false);
    }
  };

  const fieldClass =
    'w-full px-3.5 py-2.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]';
  const labelClass = 'block text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]';

  const FieldError = ({ message }) =>
    message ? (
      <p className="text-xs text-red-700 dark:text-red-300 flex items-center gap-1">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
        {message}
      </p>
    ) : null;

  return (
    <DashboardLayout
      roleScope="resident"
      title="Organization access"
      subtitle="Request onboarding for a new authority organization or claim an existing approved organization."
    >
      <div className="space-y-6">
        <div className="p-4 rounded-lg bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D] flex items-start gap-3 text-sm text-[#263746] dark:text-[#A6B4BF]">
          <Building2 className="w-5 h-5 text-[#168C83] dark:text-[#35B8A9] shrink-0 mt-0.5" />
          <p>
            Government authority staff accounts are granted after platform administrator
            review. Submitting a request or claim does not change your role until it is
            approved.
          </p>
        </div>

        {mineError && (
          <ErrorBanner
            title="Unable to load your requests"
            message={mineError}
            onRetry={fetchMine}
          />
        )}

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Request a new organization
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                Ask for your ministry, agency, or utility operator to be verified on
                CivicTrace.
              </p>
            </div>

            {newSuccess && (
              <div
                role="status"
                className="p-3 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {newSuccess}
              </div>
            )}

            {newErrors.general && (
              <div className="p-3 rounded bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {newErrors.general}
              </div>
            )}

            <form onSubmit={handleNewSubmit} noValidate className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="org-name" className={labelClass}>
                    Organization name
                  </label>
                  <input
                    id="org-name"
                    type="text"
                    value={newForm.name}
                    onChange={(e) => handleNewChange('name', e.target.value)}
                    placeholder="e.g. Ikeja Water Board"
                    disabled={newSubmitting}
                    className={fieldClass}
                  />
                  <FieldError message={newErrors.name} />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="org-code" className={labelClass}>
                    Short code
                  </label>
                  <input
                    id="org-code"
                    type="text"
                    value={newForm.code}
                    onChange={(e) => handleNewChange('code', e.target.value)}
                    placeholder="e.g. IKW-01"
                    disabled={newSubmitting}
                    className={fieldClass}
                  />
                  <FieldError message={newErrors.code} />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="org-state" className={labelClass}>
                    State
                  </label>
                  <select
                    id="org-state"
                    value={newForm.state}
                    onChange={(e) => handleNewChange('state', e.target.value)}
                    disabled={newSubmitting}
                    className={fieldClass}
                  >
                    {NIGERIAN_STATES.map((st) => (
                      <option key={st.name} value={st.name}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                  <FieldError message={newErrors.state} />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="org-contact-email" className={labelClass}>
                    Contact email
                  </label>
                  <input
                    id="org-contact-email"
                    type="email"
                    value={newForm.contactEmail}
                    onChange={(e) => handleNewChange('contactEmail', e.target.value)}
                    placeholder="office@agency.gov.ng"
                    disabled={newSubmitting}
                    className={fieldClass}
                  />
                  <FieldError message={newErrors.contact_email} />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="org-contact-phone" className={labelClass}>
                    Contact phone
                  </label>
                  <input
                    id="org-contact-phone"
                    type="text"
                    value={newForm.contactPhone}
                    onChange={(e) => handleNewChange('contactPhone', e.target.value)}
                    placeholder="+234-801-234-5678"
                    disabled={newSubmitting}
                    className={fieldClass}
                  />
                  <FieldError message={newErrors.contact_phone} />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="org-headquarters" className={labelClass}>
                    Headquarters (optional)
                  </label>
                  <input
                    id="org-headquarters"
                    type="text"
                    value={newForm.headquarters}
                    onChange={(e) => handleNewChange('headquarters', e.target.value)}
                    placeholder="e.g. Alausa, Ikeja"
                    disabled={newSubmitting}
                    className={fieldClass}
                  />
                  <FieldError message={newErrors.headquarters} />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="org-sectors" className={labelClass}>
                  Sectors covered (comma-separated)
                </label>
                <input
                  id="org-sectors"
                  type="text"
                  value={newForm.sectors}
                  onChange={(e) => handleNewChange('sectors', e.target.value)}
                  placeholder="e.g. Water Supply, Sanitation"
                  disabled={newSubmitting}
                  className={fieldClass}
                />
                <FieldError message={newErrors.sectors} />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={newSubmitting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Send className="w-4 h-4" />
                  {newSubmitting ? 'Submitting...' : 'Submit organization request'}
                </button>
              </div>
            </form>
          </section>

          <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                Claim an approved organization
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                If your agency is already verified, request staff access to it. Approval
                promotes resident accounts to authority staff and assigns the organization.
              </p>
            </div>

            {claimSuccess && (
              <div
                role="status"
                className="p-3 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {claimSuccess}
              </div>
            )}

            {claimErrors.general && (
              <div className="p-3 rounded bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {claimErrors.general}
              </div>
            )}

            {approvedError ? (
              <ErrorBanner
                title="Unable to load approved organizations"
                message={approvedError}
                onRetry={fetchApproved}
              />
            ) : approvedLoading ? (
              <LoadingSkeleton rows={3} />
            ) : approvedOrgs.length === 0 ? (
              <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
                No approved organizations are available yet. Submit a new organization
                request instead.
              </p>
            ) : (
              <form onSubmit={handleClaimSubmit} noValidate className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="claim-org" className={labelClass}>
                    Approved organization
                  </label>
                  <select
                    id="claim-org"
                    value={claimOrgId}
                    onChange={(e) => setClaimOrgId(e.target.value)}
                    disabled={claimSubmitting}
                    className={fieldClass}
                  >
                    <option value="">Select an organization</option>
                    {approvedOrgs.map((org) => (
                      <option key={org.id} value={String(org.id)}>
                        {org.name} ({org.code}) - {org.state}
                      </option>
                    ))}
                  </select>
                  <FieldError message={claimErrors.organization} />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="claim-message" className={labelClass}>
                    Message for the reviewer (optional)
                  </label>
                  <textarea
                    id="claim-message"
                    rows={3}
                    value={claimMessage}
                    onChange={(e) => setClaimMessage(e.target.value)}
                    placeholder="Describe your role at the organization."
                    disabled={claimSubmitting}
                    className={fieldClass}
                  />
                  <FieldError message={claimErrors.message} />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={claimSubmitting}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Send className="w-4 h-4" />
                    {claimSubmitting ? 'Submitting...' : 'Submit claim request'}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>

        <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-6 space-y-5">
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-[#168C83] dark:text-[#35B8A9]" />
            <h2 className="text-lg font-semibold text-[#102A43] dark:text-[#F2F6F8]">
              Your onboarding history
            </h2>
          </div>

          {mineLoading ? (
            <LoadingSkeleton rows={2} />
          ) : mine.organization_requests.length === 0 &&
            mine.claim_requests.length === 0 ? (
            <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
              You have not submitted any organization requests or claims yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                  New organization requests
                </h3>
                {mine.organization_requests.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">None yet.</p>
                ) : (
                  mine.organization_requests.map((request) => (
                    <div
                      key={request.id}
                      className="p-3 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] space-y-1"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                            {request.name}
                          </p>
                          <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                            {request.code} - {request.state}
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-semibold uppercase ${statusClass(
                            request.approval_status
                          )}`}
                        >
                          {request.approval_status}
                        </span>
                      </div>
                      {request.review_note && (
                        <p className="text-xs text-[#263746] dark:text-[#A6B4BF]">
                          Reviewer note: {request.review_note}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                  Organization claims
                </h3>
                {mine.claim_requests.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">None yet.</p>
                ) : (
                  mine.claim_requests.map((claim) => (
                    <div
                      key={claim.id}
                      className="p-3 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] space-y-1"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                            {claim.organization_name}
                          </p>
                          <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                            {claim.organization_code} - {claim.organization_state}
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-semibold uppercase ${statusClass(
                            claim.status
                          )}`}
                        >
                          {claim.status}
                        </span>
                      </div>
                      {claim.message && (
                        <p className="text-xs text-[#263746] dark:text-[#A6B4BF]">
                          Your message: {claim.message}
                        </p>
                      )}
                      {claim.decision_note && (
                        <p className="text-xs text-[#263746] dark:text-[#A6B4BF]">
                          Reviewer note: {claim.decision_note}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </section>

        <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
          Account onboarding is reviewed by CivicTrace platform administrators.
        </p>
      </div>
    </DashboardLayout>
  );
}
