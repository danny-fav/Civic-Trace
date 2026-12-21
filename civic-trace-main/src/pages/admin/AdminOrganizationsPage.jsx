import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Loader2, Search } from 'lucide-react';
import { ConfirmDialog } from '../../components/ConfirmDialog.jsx';
import { DashboardLayout } from '../../components/DashboardLayout.jsx';
import { EmptyState, ErrorBanner, LoadingSkeleton } from '../../components/StateFeedback.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { onboardingApi, organizationsApi } from '../../services/civicService.js';

export function AdminOrganizationsPage() {
  const { accessToken } = useAppState();

  const [orgsPage, setOrgsPage] = useState({
    results: [],
    count: 0,
    page: 1,
    total_pages: 0,
    page_size: 20,
  });
  const [orgsLoading, setOrgsLoading] = useState(true);
  const [orgsError, setOrgsError] = useState(null);
  const [orgActionError, setOrgActionError] = useState(null);
  const [orgSuccess, setOrgSuccess] = useState(null);

  const [search, setSearch] = useState('');
  const [approvalFilter, setApprovalFilter] = useState('');

  const [expandedOrgId, setExpandedOrgId] = useState(null);
  const [editingOrgId, setEditingOrgId] = useState(null);
  const [orgSaveId, setOrgSaveId] = useState(null);
  const [editData, setEditData] = useState({});

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null); // 'approve' | 'reject'

  const [orgDetails, setOrgDetails] = useState({});
  const [detailLoadingId, setDetailLoadingId] = useState(null);
  const [detailError, setDetailError] = useState(null);

  const [claims, setClaims] = useState([]);
  const [claimsLoading, setClaimsLoading] = useState(true);
  const [claimsError, setClaimsError] = useState(null);
  const [claimsFilter, setClaimsFilter] = useState('pending');
  const [claimActionError, setClaimActionError] = useState(null);
  const [claimSuccess, setClaimSuccess] = useState(null);
  const [claimConfirmOpen, setClaimConfirmOpen] = useState(false);
  const [claimConfirmTarget, setClaimConfirmTarget] = useState(null);
  const [claimConfirmAction, setClaimConfirmAction] = useState(null); // 'approve' | 'reject'
  const [claimProcessing, setClaimProcessing] = useState(false);

  const requestSeq = useRef(0);

  const fetchOrgs = useCallback(async () => {
    if (!accessToken) {
      setOrgsLoading(false);
      setOrgsError(null);
      setOrgsPage({
        results: [],
        count: 0,
        page: 1,
        total_pages: 0,
        page_size: 20,
      });
      return;
    }

    const seq = ++requestSeq.current;
    setOrgsLoading(true);
    setOrgsError(null);

    try {
      const params = {
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(approvalFilter ? { approval_status: approvalFilter } : {}),
        page: orgsPage.page,
      };
      const data = await organizationsApi.list(params, accessToken);

      if (seq !== requestSeq.current) {
        return;
      }

      setOrgsPage({
        results: data.results || [],
        count: data.count || 0,
        page: data.page || 1,
        total_pages: data.total_pages || 0,
        page_size: data.page_size || 20,
      });
    } catch (err) {
      if (seq !== requestSeq.current) {
        return;
      }
      setOrgsError(err.message || 'Unable to load organizations.');
      setOrgsPage({
        results: [],
        count: 0,
        page: 1,
        total_pages: 0,
        page_size: 20,
      });
    } finally {
      if (seq === requestSeq.current) {
        setOrgsLoading(false);
      }
    }
  }, [accessToken, search, approvalFilter, orgsPage.page]);

  const handleDetailToggle = useCallback(async (orgId) => {
    setOrgActionError(null);
    setOrgSuccess(null);
    setDetailError(null);
    if (expandedOrgId === orgId) {
      setExpandedOrgId(null);
      return;
    }
    setExpandedOrgId(orgId);
    if (orgDetails[orgId]) {
      return;
    }
    setDetailLoadingId(orgId);
    try {
      const data = await organizationsApi.getDetail(orgId, accessToken);
      setOrgDetails((prev) => ({ ...prev, [orgId]: data }));
    } catch (err) {
      setDetailError(
        err.message || 'Unable to load organization details and authority staff.'
      );
    } finally {
      setDetailLoadingId(null);
    }
  }, [expandedOrgId, orgDetails, accessToken]);

  const fetchClaims = useCallback(async () => {
    if (!accessToken) {
      setClaimsLoading(false);
      return;
    }
    setClaimsLoading(true);
    setClaimsError(null);
    try {
      const params = { page_size: 50 };
      if (claimsFilter) params.status = claimsFilter;
      const data = await onboardingApi.listClaims(params, accessToken);
      setClaims(Array.isArray(data?.results) ? data.results : []);
    } catch (err) {
      setClaimsError(err.message || 'Unable to load organization claims.');
      setClaims([]);
    } finally {
      setClaimsLoading(false);
    }
  }, [accessToken, claimsFilter]);

  useEffect(() => {
    fetchClaims();
  }, [fetchClaims]);

  const handleEditStart = useCallback(async (org) => {
    setOrgActionError(null);
    setOrgSuccess(null);
    setExpandedOrgId(org.id);
    setEditingOrgId(org.id);
    setEditData({
      name: org.name,
      state: org.state,
      contact_email: org.contact_email,
      contact_phone: org.contact_phone,
      headquarters: org.headquarters,
      sectors: org.sectors,
    });
    if (!orgDetails[org.id]) {
      setDetailLoadingId(org.id);
      setDetailError(null);
      try {
        const data = await organizationsApi.getDetail(org.id, accessToken);
        setOrgDetails((prev) => ({ ...prev, [org.id]: data }));
      } catch (err) {
        setDetailError(
          err.message || 'Unable to load organization details and authority staff.'
        );
      } finally {
        setDetailLoadingId(null);
      }
    }
  }, [accessToken, orgDetails]);

  const handleEditChange = useCallback((field, value) => {
    setEditData((prev) => ({ ...prev, [field]: value }));
  }, []);

  const handleEditSave = useCallback(async (orgId) => {
    setOrgActionError(null);

    const fields = {};
    if (editData.name !== undefined && editData.name !== '') fields.name = editData.name;
    if (editData.state !== undefined) fields.state = editData.state;
    if (editData.contact_email !== undefined) fields.contact_email = editData.contact_email;
    if (editData.contact_phone !== undefined) fields.contact_phone = editData.contact_phone;
    if (editData.headquarters !== undefined) fields.headquarters = editData.headquarters;
    if (editData.sectors !== undefined) fields.sectors = editData.sectors;

    setOrgSaveId(orgId);

    try {
      const updated = await organizationsApi.updateDetail(orgId, fields, accessToken);

      setOrgsPage((prev) => ({
        ...prev,
        results: prev.results.map((o) =>
          o.id === orgId ? { ...o, ...updated } : o
        ),
      }));
      setOrgDetails((prev) =>
        prev[orgId] ? { ...prev, [orgId]: { ...prev[orgId], ...updated } } : prev
      );

      setOrgSuccess('Organization details updated successfully.');
      setExpandedOrgId(orgId);
    } catch (err) {
      let message;
      if (err.status === 400) {
        message = err.data?.detail || err.data?.non_field_errors?.[0] || 'Update failed. Please try again.';
      } else if (err.status === 403) {
        message = 'Platform administrator role required.';
      } else if (err.status === 404) {
        message = 'This organization no longer exists.';
      } else if (err.status === 401) {
        message = 'Your session has expired. Please sign in again.';
      } else {
        message = err.message || 'Update failed. Please try again.';
      }

      setOrgActionError(message);
    } finally {
      setOrgSaveId(null);
    }
  }, [accessToken, editData]);

  const handleEditCancel = useCallback(() => {
    setEditingOrgId(null);
    setEditData({});
  }, []);

  const handleApproval = useCallback((org, nextStatus) => {
    setOrgActionError(null);
    setOrgSuccess(null);
    setConfirmTarget(org);
    setConfirmAction(nextStatus === 'approved' ? 'approve' : 'reject');
    setConfirmOpen(true);
  }, []);

  const [pendingDecision, setPendingDecision] = useState(null);

  const handleConfirm = useCallback(async () => {
    if (!confirmTarget || !confirmAction || !accessToken) {
      setConfirmOpen(false);
      setConfirmTarget(null);
      setConfirmAction(null);
      return;
    }

    const orgId = confirmTarget.id;
    const nextStatus = confirmAction === 'approve' ? 'approved' : 'rejected';

    setOrgActionError(null);
    setPendingDecision({ id: orgId, nextStatus });

    try {
      const updated = await organizationsApi.updateApproval(orgId, nextStatus, accessToken);

      setOrgsPage((prev) => ({
        ...prev,
        results: prev.results.map((o) =>
          o.id === orgId ? { ...o, ...updated } : o
        ),
      }));
      setOrgDetails((prev) =>
        prev[orgId] ? { ...prev, [orgId]: { ...prev[orgId], ...updated } } : prev
      );

      setOrgSuccess(
        `Organization ${nextStatus === 'approved' ? 'approved' : 'rejected'} successfully.`
      );
    } catch (err) {
      let message;
      if (err.status === 400) {
        message = err.data?.detail || 'Approval decision failed. Please try again.';
      } else if (err.status === 403) {
        message = 'Platform administrator role required.';
      } else if (err.status === 404) {
        message = 'This organization no longer exists.';
      } else if (err.status === 401) {
        message = 'Your session has expired. Please sign in again.';
      } else {
        message = `Approval decision failed. Please try again.`;
      }

      setOrgActionError(message);
    } finally {
      setPendingDecision(null);
      setConfirmOpen(false);
      setConfirmTarget(null);
      setConfirmAction(null);
    }
  }, [accessToken, confirmTarget, confirmAction]);

  const handleCancel = useCallback(() => {
    setPendingDecision(null);
    setConfirmOpen(false);
    setConfirmTarget(null);
    setConfirmAction(null);
  }, []);

  const handleClaimDecisionClick = useCallback((claim, action) => {
    setClaimActionError(null);
    setClaimSuccess(null);
    setClaimConfirmTarget(claim);
    setClaimConfirmAction(action);
    setClaimConfirmOpen(true);
  }, []);

  const handleClaimConfirm = useCallback(async () => {
    if (!claimConfirmTarget || !claimConfirmAction || !accessToken) {
      setClaimConfirmOpen(false);
      setClaimConfirmTarget(null);
      setClaimConfirmAction(null);
      return;
    }
    const claimId = claimConfirmTarget.id;
    const status = claimConfirmAction === 'approve' ? 'approved' : 'rejected';
    setClaimActionError(null);
    setClaimProcessing(true);
    try {
      await onboardingApi.decideClaim(claimId, { status }, accessToken);
      setClaimSuccess(
        `Claim for ${claimConfirmTarget.organization_name} ${
          status === 'approved' ? 'approved' : 'rejected'
        } successfully.`
      );
      await fetchClaims();
      if (status === 'approved') {
        await fetchOrgs();
      }
    } catch (err) {
      let message;
      if (err.status === 400) {
        message = err.data?.detail || 'Claim decision failed. Please try again.';
      } else if (err.status === 403) {
        message = 'Platform administrator role required.';
      } else if (err.status === 404) {
        message = 'This claim request no longer exists.';
      } else if (err.status === 401) {
        message = 'Your session has expired. Please sign in again.';
      } else {
        message =
          err.data?.detail ||
          err.message ||
          'Claim decision failed. Please try again.';
      }
      setClaimActionError(message);
    } finally {
      setClaimProcessing(false);
      setClaimConfirmOpen(false);
      setClaimConfirmTarget(null);
      setClaimConfirmAction(null);
    }
  }, [accessToken, claimConfirmTarget, claimConfirmAction, fetchClaims, fetchOrgs]);

  const handleClaimCancel = useCallback(() => {
    setClaimConfirmOpen(false);
    setClaimConfirmTarget(null);
    setClaimConfirmAction(null);
  }, []);

  useEffect(() => {
    setOrgsPage((prev) => ({ ...prev, page: 1 }));
  }, [accessToken, search, approvalFilter]);

  useEffect(() => {
    fetchOrgs();
  }, [fetchOrgs]);

  const debouncedSearchRef = useRef(null);

  useEffect(() => {
    if (debouncedSearchRef.current) {
      clearTimeout(debouncedSearchRef.current);
    }
    debouncedSearchRef.current = setTimeout(() => {
      setOrgsPage((prev) => ({ ...prev, page: 1 }));
    }, 300);
    return () => {
      if (debouncedSearchRef.current) {
        clearTimeout(debouncedSearchRef.current);
      }
    };
  }, [search]);

  const orgs = orgsPage.results;
  const totalPages = Math.max(orgsPage.total_pages, 1);

  const statusCounts = useMemo(() => {
    const counts = { pending: 0, approved: 0, rejected: 0, all: orgs.length };
    for (const org of orgs) {
      if (org.approval_status === 'pending') counts.pending += 1;
      else if (org.approval_status === 'approved') counts.approved += 1;
      else if (org.approval_status === 'rejected') counts.rejected += 1;
    }
    return counts;
  }, [orgs]);

  const statusLabel = useMemo(
    () => ({
      pending: 'Pending',
      approved: 'Approved',
      rejected: 'Rejected',
    }),
    []
  );

  const statusVariant = useMemo(
    () => ({
      pending: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
      approved: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800',
      rejected: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
    }),
    []
  );

  const goToPage = (page) => {
    setOrgsPage((prev) => ({ ...prev, page }));
  };

  const formatSectors = (sectors) => {
    if (!Array.isArray(sectors) || sectors.length === 0) return 'Not specified';
    return sectors.join(', ');
  };

  return (
    <DashboardLayout
      roleScope="admin"
      title="Organization management"
      subtitle="Verify government ministries, agencies, and utility operators before granting authority triage access."
    >
      {orgSuccess ? (
        <div
          role="status"
          className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <span className="w-5 h-5 text-emerald-700 dark:text-emerald-300 shrink-0">&#10004;</span>
            <div>
              <h4 className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">Success</h4>
              <p className="text-sm text-emerald-700 dark:text-emerald-300 mt-0.5">{orgSuccess}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setOrgSuccess(null)}
            className="px-3 py-1.5 rounded border border-emerald-300 dark:border-emerald-700 text-xs font-semibold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 self-start sm:self-auto"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-4 flex flex-col sm:flex-row gap-3 justify-between">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-[#64748B] dark:text-[#A6B4BF] absolute left-3 top-2.5"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search organizations by name, code, state, or headquarters..."
            aria-label="Search organizations"
            className="w-full pl-9 pr-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
          />
        </div>

        <select
          value={approvalFilter}
          onChange={(e) => setApprovalFilter(e.target.value)}
          aria-label="Filter organizations by approval status"
          className="px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
        >
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>
      </section>

      <section className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8]">
              Organization access claims
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] mt-0.5">
              Review staff access requests for approved organizations. Approval assigns the
              organization and promotes resident accounts to authority staff.
            </p>
          </div>
          <select
            value={claimsFilter}
            onChange={(e) => setClaimsFilter(e.target.value)}
            aria-label="Filter organization claims by status"
            className="px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
          >
            <option value="pending">Pending claims</option>
            <option value="">All claims</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>

        {claimSuccess ? (
          <div
            role="status"
            className="p-3 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3"
          >
            <span>{claimSuccess}</span>
            <button
              type="button"
              onClick={() => setClaimSuccess(null)}
              className="text-xs font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {claimActionError ? (
          <ErrorBanner
            title="Claim action failed"
            message={claimActionError}
            onRetry={() => setClaimActionError(null)}
          />
        ) : null}

        {claimsError ? (
          <ErrorBanner
            title="Unable to load organization claims"
            message={claimsError}
            onRetry={fetchClaims}
          />
        ) : claimsLoading ? (
          <LoadingSkeleton rows={2} />
        ) : claims.length === 0 ? (
          <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">
            No {claimsFilter ? claimsFilter : ''} organization claims to review.
          </p>
        ) : (
          <div className="space-y-2">
            {claims.map((claim) => (
              <div
                key={claim.id}
                className="p-3.5 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                      {claim.user_name}
                    </p>
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-semibold uppercase ${
                        statusVariant[claim.status] || statusVariant.pending
                      }`}
                    >
                      {statusLabel[claim.status] || claim.status}
                    </span>
                  </div>
                  <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                    {claim.user_email} ({claim.user_role}) wants to join{' '}
                    <span className="font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                      {claim.organization_name}
                    </span>{' '}
                    ({claim.organization_code}, {claim.organization_state})
                  </p>
                  {claim.message && (
                    <p className="text-xs text-[#263746] dark:text-[#A6B4BF]">
                      Message: {claim.message}
                    </p>
                  )}
                  {claim.decision_note && (
                    <p className="text-xs text-[#263746] dark:text-[#A6B4BF]">
                      Reviewer note: {claim.decision_note}
                    </p>
                  )}
                </div>
                {claim.status === 'pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleClaimDecisionClick(claim, 'approve')}
                      aria-label={`Approve claim from ${claim.user_name}`}
                      className="px-3.5 py-2 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-xs font-semibold transition-colors"
                    >
                      Approve claim
                    </button>
                    <button
                      type="button"
                      onClick={() => handleClaimDecisionClick(claim, 'reject')}
                      aria-label={`Reject claim from ${claim.user_name}`}
                      className="px-3.5 py-2 rounded border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold transition-colors"
                    >
                      Reject claim
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {detailError ? (
        <ErrorBanner
          title="Unable to load organization detail"
          message={detailError}
          onRetry={() => setDetailError(null)}
        />
      ) : null}

      {orgsLoading ? (
        <div className="space-y-3" aria-label="Loading organizations" aria-busy="true">
          {[1, 2, 3].map((item) => (
            <div
              key={item}
              className="rounded-lg border border-[#E2E8F0] bg-white p-4 dark:border-[#30414D] dark:bg-[#192630]"
            >
              <LoadingSkeleton rows={2} />
            </div>
          ))}
        </div>
      ) : orgsError ? (
        <ErrorBanner
          title="Unable to load organizations"
          message={orgsError}
          onRetry={fetchOrgs}
        />
      ) : orgs.length === 0 ? (
        <EmptyState
          title="No matching organizations"
          description="Clear your search query or filter to view all registered organizations."
          actionLabel="Clear filters"
          onAction={() => {
            setSearch('');
            setApprovalFilter('');
          }}
        />
      ) : (
        <>
          <div className="space-y-3">
            {orgs.map((org) => (
              <article
                key={org.id}
                className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg overflow-hidden"
              >
                <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`px-2 py-0.5 rounded border font-semibold uppercase ${statusVariant[org.approval_status] || statusVariant.pending}`}
                      >
                        {statusLabel[org.approval_status] || org.approval_status}
                      </span>
                      <span className="font-mono font-semibold text-[#102A43] dark:text-[#F2F6F8]">
                        {org.code}
                      </span>
                      <span className="text-[#64748B] dark:text-[#A6B4BF]">· {org.authority_count} authority staff</span>
                    </div>

                    <h2
                      className="text-base font-semibold text-[#102A43] dark:text-[#F2F6F8] cursor-pointer"
                      onClick={() => handleDetailToggle(org.id)}
                    >
                      {org.name}
                    </h2>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-[#64748B] dark:text-[#A6B4BF]">
                      <span className="inline-flex items-center gap-1">
                        {org.state}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {org.contact_email || 'No contact email'}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {org.sectors && org.sectors.length > 0 ? (
                        org.sectors.map((sec) => (
                          <span
                            key={sec}
                            className="px-2 py-0.5 rounded bg-[#F5F7F8] dark:bg-[#101820] border border-[#E2E8F0] dark:border-[#30414D] text-[11px] text-[#263746] dark:text-[#A6B4BF]"
                          >
                            {sec}
                          </span>
                        ))
                      ) : (
                        <span className="text-[11px] text-[#64748B] dark:text-[#A6B4BF] italic">No sectors specified</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {org.approval_status === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={editingOrgId === org.id || pendingDecision?.id === org.id}
                          onClick={() => handleApproval(org, 'approved')}
                          aria-label={`Approve ${org.name}`}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                        >
                          {pendingDecision?.id === org.id && pendingDecision?.nextStatus === 'approved' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <span>Approve</span>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={editingOrgId === org.id || pendingDecision?.id === org.id}
                          onClick={() => handleApproval(org, 'rejected')}
                          aria-label={`Reject ${org.name}`}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                        >
                          {pendingDecision?.id === org.id && pendingDecision?.nextStatus === 'rejected' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <span>Reject</span>
                          )}
                        </button>
                      </>
                    )}
                    {org.approval_status !== 'pending' && (
                      <button
                        type="button"
                        onClick={() =>
                          editingOrgId === org.id
                            ? handleEditCancel()
                            : handleEditStart(org)
                        }
                        aria-label={
                          editingOrgId === org.id
                            ? `Close edit form for ${org.name}`
                            : `Edit ${org.name} details`
                        }
                        className={`px-3.5 py-2 rounded text-xs font-semibold border transition-colors ${
                          editingOrgId === org.id
                            ? 'border-[#CBD5E1] dark:border-[#30414D] text-[#64748B] dark:text-[#A6B4BF] bg-[#F5F7F8] dark:bg-[#101820]'
                            : 'border-[#168C83] text-[#168C83] hover:bg-[#168C83]/10 dark:hover:bg-[#168C83]/20'
                        }`}
                      >
                        {editingOrgId === org.id ? 'Cancel edit' : 'Edit'}
                      </button>
                    )}
                  </div>
                </div>

                {expandedOrgId === org.id && (
                  <div className="border-t border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] p-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                      <div>
                        <p className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] uppercase tracking-wider mb-1">Organization code</p>
                        <p className="text-sm text-[#263746] dark:text-[#A6B4BF] font-mono">{org.code}</p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] uppercase tracking-wider mb-1">State</p>
                        <p className="text-sm text-[#263746] dark:text-[#A6B4BF]">{org.state}</p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] uppercase tracking-wider mb-1">Headquarters</p>
                        <p className="text-sm text-[#263746] dark:text-[#A6B4BF]">{org.headquarters || 'Not specified'}</p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] uppercase tracking-wider mb-1">Contact phone</p>
                        <p className="text-sm text-[#263746] dark:text-[#A6B4BF]">{org.contact_phone || 'Not specified'}</p>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <p className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] uppercase tracking-wider mb-1">
                          Requested by
                        </p>
                        <p className="text-sm text-[#263746] dark:text-[#A6B4BF]">
                          {orgDetails[org.id]?.submitted_by_name
                            ? `${orgDetails[org.id].submitted_by_name} (${orgDetails[org.id].submitted_by_email})`
                            : orgDetails[org.id]
                              ? 'Not provided'
                              : org.submitted_by_name || 'Not provided'}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] uppercase tracking-wider mb-1">
                          Review decision
                        </p>
                        <p className="text-sm text-[#263746] dark:text-[#A6B4BF]">
                          {orgDetails[org.id]?.reviewed_by_name
                            ? `Reviewed by ${orgDetails[org.id].reviewed_by_name}`
                            : 'Not reviewed yet'}
                          {orgDetails[org.id]?.review_note
                            ? ` - ${orgDetails[org.id].review_note}`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4">
                      <p className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] uppercase tracking-wider mb-2">Authority staff</p>
                      {detailLoadingId === org.id ? (
                        <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                          Loading authority staff...
                        </p>
                      ) : (
                      <div className="space-y-2">
                        {(orgDetails[org.id]?.authority_users || org.authority_users || []).length > 0 ? (
                          (orgDetails[org.id]?.authority_users || org.authority_users).map((user) => (
                            <div
                              key={user.id}
                              className="flex items-center justify-between gap-3 p-2 rounded border border-[#E2E8F0] dark:border-[#30414D] bg-white dark:bg-[#101820]"
                            >
                              <div>
                                <p className="text-sm font-medium text-[#102A43] dark:text-[#F2F6F8]">{user.name}</p>
                                <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">{user.email}</p>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                  user.is_active
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                                    : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800'
                                }`}
                              >
                                {user.is_active ? 'Active' : 'Inactive'}
                              </span>
                            </div>
                          ))
                        ) : (
                          <p className="text-sm text-[#64748B] dark:text-[#A6B4BF]">No authority staff assigned.</p>
                        )}
                      </div>
                      )}
                    </div>

                    {editingOrgId === org.id && (
                      <div className="mt-4 pt-4 border-t border-[#E2E8F0] dark:border-[#30414D]">
                        <p className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] uppercase tracking-wider mb-3">Edit details</p>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-[#64748B] dark:text-[#A6B4BF] mb-1">Name</label>
                            <input
                              type="text"
                              value={editData.name ?? org.name}
                              onChange={(e) => handleEditChange('name', e.target.value)}
                              aria-label="Organization name"
                              className="w-full px-2 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[#64748B] dark:text-[#A6B4BF] mb-1">State</label>
                            <input
                              type="text"
                              value={editData.state ?? org.state}
                              onChange={(e) => handleEditChange('state', e.target.value)}
                              aria-label="Organization state"
                              className="w-full px-2 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                            />
                          </div>
                          <div className="md:col-span-2">
                            <label className="block text-xs font-semibold text-[#64748B] dark:text-[#A6B4BF] mb-1">Contact email</label>
                            <input
                              type="email"
                              value={editData.contact_email ?? org.contact_email}
                              onChange={(e) => handleEditChange('contact_email', e.target.value)}
                              aria-label="Contact email"
                              className="w-full px-2 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                            />
                          </div>
                          <div className="md:col-span-2">
                            <label className="block text-xs font-semibold text-[#64748B] dark:text-[#A6B4BF] mb-1">Contact phone</label>
                            <input
                              type="text"
                              value={editData.contact_phone ?? org.contact_phone}
                              onChange={(e) => handleEditChange('contact_phone', e.target.value)}
                              aria-label="Contact phone"
                              className="w-full px-2 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                            />
                          </div>
                          <div className="md:col-span-2">
                            <label className="block text-xs font-semibold text-[#64748B] dark:text-[#A6B4BF] mb-1">Headquarters</label>
                            <input
                              type="text"
                              value={editData.headquarters ?? org.headquarters}
                              onChange={(e) => handleEditChange('headquarters', e.target.value)}
                              aria-label="Headquarters"
                              className="w-full px-2 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                            />
                          </div>
                          <div className="md:col-span-2">
                            <label className="block text-xs font-semibold text-[#64748B] dark:text-[#A6B4BF] mb-1">Sectors (comma-separated)</label>
                            <input
                              type="text"
                              value={editData.sectors ? editData.sectors.join(', ') : (org.sectors ? org.sectors.join(', ') : '')}
                              onChange={(e) =>
                                handleEditChange(
                                  'sectors',
                                  e.target.value.split(',').map((s) => s.trim()).filter(Boolean)
                                )
                              }
                              aria-label="Sectors"
                              placeholder="e.g. Roads, Drainage, Waste management"
                              className="w-full px-2 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
                            />
                          </div>
                        </div>
                        <div className="mt-4 flex items-center gap-2">
                          <button
                            type="button"
                            disabled={orgSaveId === org.id}
                            onClick={() => handleEditSave(org.id)}
                            aria-label="Save organization changes"
                            className="px-4 py-2 rounded bg-[#168C83] hover:bg-[#12716A] dark:bg-[#35B8A9] dark:text-[#101820] text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                          >
                            {orgSaveId === org.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              'Save changes'
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={handleEditCancel}
                            className="px-4 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] text-[#263746] dark:text-[#A6B4BF] hover:bg-[#F5F7F8] dark:hover:bg-[#101820] text-xs font-semibold transition-colors"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={orgsPage.page <= 1}
                onClick={() => goToPage(orgsPage.page - 1)}
                className="px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-xs text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Prev
              </button>
              <span className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                Page {orgsPage.page} of {totalPages} ({orgsPage.count} organizations)
              </span>
              <button
                type="button"
                disabled={orgsPage.page >= totalPages}
                onClick={() => goToPage(orgsPage.page + 1)}
                className="px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-xs text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Next
              </button>
            </div>
          )}

          {orgActionError ? (
            <ErrorBanner
              title="Action failed"
              message={orgActionError}
              onRetry={() => setOrgActionError(null)}
            />
          ) : null}

          <ConfirmDialog
            open={confirmOpen}
            title={
              confirmAction === 'approve'
                ? `Approve "${confirmTarget?.name}"`
                : `Reject "${confirmTarget?.name}"`
            }
            message={
              confirmAction === 'approve'
                ? `Grant ${confirmTarget?.name} verified authority status to triage and resolve resident reports?`
                : `Reject ${confirmTarget?.name}'s verification request? They will not be able to modify public reports.`
            }
            confirmLabel={confirmAction === 'approve' ? 'Approve agency' : 'Reject agency'}
            destructive={confirmAction === 'reject'}
            busy={Boolean(pendingDecision)}
            onConfirm={handleConfirm}
            onCancel={handleCancel}
          />

          <ConfirmDialog
            open={claimConfirmOpen}
            title={
              claimConfirmAction === 'approve'
                ? `Approve claim from "${claimConfirmTarget?.user_name}"`
                : `Reject claim from "${claimConfirmTarget?.user_name}"`
            }
            message={
              claimConfirmAction === 'approve'
                ? `Assign ${claimConfirmTarget?.user_name} to ${claimConfirmTarget?.organization_name} as authority staff? Resident accounts will be promoted to authority staff.`
                : `Reject ${claimConfirmTarget?.user_name}'s request to join ${claimConfirmTarget?.organization_name}? The claimant's role and organization will not change.`
            }
            confirmLabel={claimConfirmAction === 'approve' ? 'Approve claim' : 'Reject claim'}
            destructive={claimConfirmAction === 'reject'}
            busy={claimProcessing}
            onConfirm={handleClaimConfirm}
            onCancel={handleClaimCancel}
          />
        </>
      )}
    </DashboardLayout>
  );
}
