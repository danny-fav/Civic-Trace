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
import { EmptyState, ErrorBanner } from '../../components/StateFeedback.jsx';
import { useAppState } from '../../context/AppStateContext.jsx';
import { adminUsersApi, onboardingApi } from '../../services/civicService.js';
import {
  userDisplayName,
  userJurisdictionLabel,
  userSecondaryInfo,
} from '../../utils/adminUsers.js';
import { USER_ROLES } from '../../utils/civicConstants.js';

export function AdminUsersPage() {
  const { accessToken } = useAppState();

  const [usersPage, setUsersPage] = useState({
    results: [],
    count: 0,
    page: 1,
    total_pages: 0,
    page_size: 20,
  });
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState(null);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [pendingUserId, setPendingUserId] = useState(null);
  const [profileEditUserId, setProfileEditUserId] = useState(null);
  const [profileEditData, setProfileEditData] = useState({});
  const [userActionError, setUserActionError] = useState(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null); // 'suspend' | 'activate' | 'role'

  const [expandedUserId, setExpandedUserId] = useState(null);
  const [auditHistory, setAuditHistory] = useState({});

  const [organizations, setOrganizations] = useState([]);
  const [assigningUserId, setAssigningUserId] = useState(null);

  const requestSeq = useRef(0);

  useEffect(() => {
    let cancelled = false;
    if (!accessToken) {
      setOrganizations([]);
      return undefined;
    }
    onboardingApi
      .approvedOrganizations()
      .then((data) => {
        if (!cancelled) setOrganizations(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (!cancelled) setOrganizations([]);
      });
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  const fetchUsers = useCallback(async () => {
    if (!accessToken) {
      setUsersLoading(false);
      setUsersError(null);
      setUsersPage({
        results: [],
        count: 0,
        page: 1,
        total_pages: 0,
        page_size: 20,
      });
      return;
    }

    const seq = ++requestSeq.current;
    setUsersLoading(true);
    setUsersError(null);

    try {
      const params = {
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(roleFilter ? { role: roleFilter } : {}),
        ...(statusFilter ? { is_active: statusFilter === 'Active' ? 'true' : 'false' } : {}),
        page: usersPage.page,
      };
      const data = await adminUsersApi.list(params, accessToken);

      if (seq !== requestSeq.current) {
        return;
      }

      setUsersPage({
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
      setUsersError(err.message || 'Unable to load users.');
      setUsersPage({
        results: [],
        count: 0,
        page: 1,
        total_pages: 0,
        page_size: 20,
      });
    } finally {
      if (seq === requestSeq.current) {
        setUsersLoading(false);
      }
    }
  }, [accessToken, search, roleFilter, statusFilter, usersPage.page]);

  const handleStatusChange = useCallback((user, isActive) => {
    setUserActionError(null);
    setPendingUserId(user.id);
    setConfirmTarget(user);
    setConfirmAction(isActive ? 'activate' : 'suspend');
    setConfirmOpen(true);
  }, []);

  const handleRoleChange = useCallback((user, newRole) => {
    setUserActionError(null);
    setPendingUserId(user.id);
    setConfirmTarget(user);
    setConfirmAction('role');
    setConfirmOpen(true);
    setConfirmTarget({ ...user, pendingRole: newRole });
  }, []);

  const handleConfirm = useCallback(async () => {
    if (!confirmTarget || !confirmAction || !accessToken) {
      setConfirmOpen(false);
      setConfirmTarget(null);
      setConfirmAction(null);
      return;
    }

    const userId = confirmTarget.id;

    setUserActionError(null);

    try {
      if (confirmAction === 'role') {
        const updated = await adminUsersApi.updateRole(
          userId,
          confirmTarget.pendingRole,
          accessToken
        );

        setUsersPage((prev) => ({
          ...prev,
          results: prev.results.map((u) =>
            u.id === userId ? { ...u, ...updated } : u
          ),
        }));
      } else {
        const isActive = confirmAction === 'activate';
        const updated = await adminUsersApi.updateStatus(
          userId,
          isActive,
          accessToken
        );

        setUsersPage((prev) => ({
          ...prev,
          results: prev.results.map((u) =>
            u.id === userId ? { ...u, ...updated } : u
          ),
        }));
      }

      setPendingUserId(null);
    } catch (err) {
      setPendingUserId(null);

      let message;
      if (err.status === 400) {
        message = err.data?.detail || 'Validation failed. Please try again.';
      } else if (err.status === 403) {
        message = 'Platform administrator role required.';
      } else if (err.status === 404) {
        message = 'This account no longer exists.';
      } else if (err.status === 409) {
        if (confirmAction === 'role') {
          message =
            'Cannot change the role of the last active platform administrator. At least one administrator must remain active.';
        } else {
          message =
            'Cannot suspend the last active platform administrator. At least one administrator must remain active.';
        }
      } else if (err.status === 401) {
        message = 'Your session has expired. Please sign in again.';
      } else {
        message =
          confirmAction === 'role'
            ? 'Role change failed. Please try again.'
            : 'Account status change failed. Please try again.';
      }

      setUserActionError(message);
    } finally {
      setConfirmOpen(false);
      setConfirmTarget(null);
      setConfirmAction(null);
    }
  }, [accessToken, confirmTarget, confirmAction]);

  const handleCancel = useCallback(() => {
    setPendingUserId(null);
    setConfirmOpen(false);
    setConfirmTarget(null);
    setConfirmAction(null);
  }, []);

  const handleProfileEdit = useCallback((user) => {
    setUserActionError(null);
    setProfileEditUserId(user.id);
    setProfileEditData({
      name: user.name ?? '',
      state: user.state ?? '',
      lga: user.lga ?? '',
    });
  }, []);

  const handleProfileSave = useCallback(async (user) => {
    const fields = {};
    if (profileEditData.name !== undefined) fields.name = profileEditData.name;
    if (profileEditData.state !== undefined) fields.state = profileEditData.state;
    if (profileEditData.lga !== undefined) fields.lga = profileEditData.lga;

    setUserActionError(null);
    setPendingUserId(user.id);

    try {
      const updated = await adminUsersApi.updateUserProfile(
        user.id,
        fields,
        accessToken
      );

      setUsersPage((prev) => ({
        ...prev,
        results: prev.results.map((u) =>
          u.id === user.id ? { ...u, ...updated } : u
        ),
      }));

      setProfileEditUserId(null);
      setProfileEditData({});
    } catch (err) {
      setPendingUserId(null);

      let message;
      if (err.status === 400) {
        message = err.data?.detail || 'Profile update failed. Please try again.';
      } else if (err.status === 403) {
        message = 'Platform administrator role required.';
      } else if (err.status === 404) {
        message = 'This account no longer exists.';
      } else if (err.status === 401) {
        message = 'Your session has expired. Please sign in again.';
      } else {
        message = err.message || 'Profile update failed. Please try again.';
      }

      setUserActionError(message);
    } finally {
      setPendingUserId(null);
    }
  }, [accessToken, profileEditData]);

  const handleProfileCancel = useCallback(() => {
    setProfileEditUserId(null);
    setProfileEditData({});
  }, []);

  const handleProfileChange = useCallback((field, value) => {
    setProfileEditData((prev) => ({ ...prev, [field]: value }));
  }, []);

  const handleOrganizationChange = useCallback(async (user, rawValue) => {
    if (!accessToken) return;
    setUserActionError(null);
    setAssigningUserId(user.id);
    try {
      const updated = await adminUsersApi.assignOrganization(
        user.id,
        rawValue === '' ? null : Number(rawValue),
        accessToken
      );
      setUsersPage((prev) => ({
        ...prev,
        results: prev.results.map((u) =>
          u.id === user.id ? { ...u, ...updated } : u
        ),
      }));
      setAuditHistory((prev) => {
        if (!prev[user.id]) return prev;
        const next = { ...prev };
        delete next[user.id];
        return next;
      });
    } catch (err) {
      let message;
      if (err.status === 400) {
        message =
          err.data?.detail ||
          err.data?.organization?.[0] ||
          'Organization assignment failed. Only authority staff can be assigned to approved organizations.';
      } else if (err.status === 403) {
        message = 'Platform administrator role required.';
      } else if (err.status === 404) {
        message = 'This account no longer exists.';
      } else if (err.status === 401) {
        message = 'Your session has expired. Please sign in again.';
      } else {
        message = err.message || 'Organization assignment failed. Please try again.';
      }
      setUserActionError(message);
    } finally {
      setAssigningUserId(null);
    }
  }, [accessToken]);

  const toggleHistory = useCallback(async (userId) => {
    if (expandedUserId === userId) {
      setExpandedUserId(null);
      return;
    }

    setUserActionError(null);
    setExpandedUserId(userId);

    if (auditHistory[userId]) {
      return;
    }

    try {
      const data = await adminUsersApi.getUserAuditHistory(userId, accessToken);
      setAuditHistory((prev) => ({
        ...prev,
        [userId]: data.history || [],
      }));
    } catch (err) {
      setExpandedUserId(null);
      let message;
      if (err.status === 401) {
        message = 'Your session has expired. Please sign in again.';
      } else if (err.status === 403) {
        message = 'Platform administrator role required.';
      } else if (err.status === 404) {
        message = 'This account no longer exists.';
      } else {
        message = err.message || 'Unable to load audit history.';
      }
      setUserActionError(message);
    }
  }, [accessToken, expandedUserId, auditHistory]);

  useEffect(() => {
    setUsersPage((prev) => ({ ...prev, page: 1 }));
  }, [accessToken, search, roleFilter, statusFilter]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const users = usersPage.results;
  const totalPages = Math.max(usersPage.total_pages, 1);

  const debouncedSearchRef = useRef(null);

  useEffect(() => {
    if (debouncedSearchRef.current) {
      clearTimeout(debouncedSearchRef.current);
    }
    debouncedSearchRef.current = setTimeout(() => {
      setUsersPage((prev) => ({ ...prev, page: 1 }));
    }, 300);
    return () => {
      if (debouncedSearchRef.current) {
        clearTimeout(debouncedSearchRef.current);
      }
    };
  }, [search]);

  const statusLabel = useMemo(
    () => ({
      true: 'Active',
      false: 'Suspended',
    }),
    []
  );

  const goToPage = (page) => {
    setUsersPage((prev) => ({ ...prev, page }));
  };

  const roleOptions = [
    { value: USER_ROLES.RESIDENT, label: 'Resident' },
    { value: USER_ROLES.AUTHORITY, label: 'Authority Staff' },
    { value: USER_ROLES.ADMIN, label: 'Platform Admin' },
  ];

  return (
    <DashboardLayout
      roleScope="admin"
      title="User management"
      subtitle="View registered resident, authority staff, and administrator accounts."
    >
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
            placeholder="Search users by name, email, state, or LGA..."
            aria-label="Search platform users"
            className="w-full pl-9 pr-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
          />
        </div>

        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          aria-label="Filter users by role"
          className="px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
        >
          <option value="">All roles</option>
          <option value={USER_ROLES.RESIDENT}>Residents</option>
          <option value={USER_ROLES.AUTHORITY}>Authority staff</option>
          <option value={USER_ROLES.ADMIN}>Administrators</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter users by account status"
          className="px-3 py-2 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-sm text-[#102A43] dark:text-[#F2F6F8]"
        >
          <option value="">All accounts</option>
          <option value="Active">Active</option>
          <option value="Suspended">Suspended</option>
        </select>
      </section>

      {usersLoading ? (
        <div className="h-64 flex items-center justify-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#168C83] dark:border-[#35B8A9]" />
        </div>
      ) : usersError ? (
        <ErrorBanner
          title="Unable to load users"
          message={usersError}
          onRetry={fetchUsers}
        />
      ) : users.length === 0 ? (
        <EmptyState
          title="No matching user accounts"
          description="Clear your search query or filters to view all registered accounts."
          actionLabel="Clear filters"
          onAction={() => {
            setSearch('');
            setRoleFilter('');
            setStatusFilter('');
          }}
        />
      ) : (
        <>
          <div className="hidden md:block bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F5F7F8] dark:bg-[#101820] border-b border-[#E2E8F0] dark:border-[#30414D] text-xs font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#A6B4BF]">
                <tr>
                  <th className="px-5 py-3">User</th>
                  <th className="px-5 py-3">Jurisdiction</th>
                  <th className="px-5 py-3">Organization</th>
                  <th className="px-5 py-3">Role</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#30414D]">
                {users.map((user) => (
                  <>
                    <tr>
                      <td className="px-5 py-4">
                        {profileEditUserId === user.id ? (
                          <div className="flex items-start gap-2">
                            <input
                              type="text"
                              value={profileEditData.name ?? user.name}
                              onChange={(e) =>
                                handleProfileChange('name', e.target.value)
                              }
                              placeholder="Name"
                              aria-label={`Edit ${userDisplayName(user)}'s name`}
                              className="px-2 py-1 rounded text-xs border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-[#102A43] dark:text-[#F2F6F8] w-full"
                            />
                            <input
                              type="text"
                              value={profileEditData.state ?? user.state}
                              onChange={(e) =>
                                handleProfileChange('state', e.target.value)
                              }
                              placeholder="State"
                              aria-label={`Edit ${userDisplayName(user)}'s state`}
                              className="px-2 py-1 rounded text-xs border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-[#102A43] dark:text-[#F2F6F8] w-full"
                            />
                            <input
                              type="text"
                              value={profileEditData.lga ?? user.lga}
                              onChange={(e) =>
                                handleProfileChange('lga', e.target.value)
                              }
                              placeholder="LGA"
                              aria-label={`Edit ${userDisplayName(user)}'s LGA`}
                              className="px-2 py-1 rounded text-xs border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-[#102A43] dark:text-[#F2F6F8] w-full"
                            />
                            <button
                              type="button"
                              disabled={pendingUserId === user.id}
                              onClick={() => handleProfileSave(user)}
                              className="px-2 py-1 rounded text-xs font-medium border-[#2563EB] text-[#2563EB] hover:bg-[#2563EB]/10 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={handleProfileCancel}
                              className="px-2 py-1 rounded text-xs font-medium border border-[#64748B] text-[#64748B] hover:bg-[#F5F7F8]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div>
                            <p className="font-semibold text-[#102A43] dark:text-[#F2F6F8] cursor-pointer break-words" onClick={() => toggleHistory(user.id)}>
                              {userDisplayName(user)}
                            </p>
                            <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] break-words">
                              {userSecondaryInfo(user)}
                            </p>
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-4 text-xs text-[#263746] dark:text-[#A6B4BF]">
                        {userJurisdictionLabel(user)}
                      </td>
                      <td className="px-5 py-4">
                        {user.role === USER_ROLES.AUTHORITY ? (
                          <select
                            value={user.organization_id ?? ''}
                            onChange={(e) => handleOrganizationChange(user, e.target.value)}
                            disabled={assigningUserId === user.id}
                            aria-label={`Assign organization for ${userDisplayName(user)}`}
                            className="px-2 py-1 rounded text-xs border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-[#102A43] dark:text-[#F2F6F8] max-w-[180px] disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <option value="">Not assigned</option>
                            {organizations.map((org) => (
                              <option key={org.id} value={org.id}>
                                {org.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                            {user.organization_name || 'Not applicable'}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        {pendingUserId === user.id && confirmAction === 'role' ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <select
                            value={user.role}
                            onChange={(e) =>
                              handleRoleChange(user, e.target.value)
                            }
                            disabled={pendingUserId === user.id}
                            aria-label={`Change ${userDisplayName(user)}'s role`}
                            className={`px-2 py-1 rounded text-xs border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                              pendingUserId === user.id
                                ? 'border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820]'
                                : 'border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820]'
                            }`}
                          >
                            {roleOptions.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold border ${
                            user.is_active
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                              : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800'
                          }`}
                        >
                          {user.is_active ? 'Active' : 'Suspended'}
                        </span>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={pendingUserId === user.id}
                            onClick={() => handleProfileEdit(user)}
                            aria-label={`Edit ${userDisplayName(user)}'s profile`}
                            className={`px-3 py-1.5 rounded text-xs font-medium border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                              pendingUserId === user.id
                                ? 'border-[#CBD5E1] dark:border-[#30414D] text-[#64748B] dark:text-[#A6B4BF] bg-[#F5F7F8] dark:bg-[#101820]'
                                : 'border-[#2563EB] text-[#2563EB] hover:bg-[#2563EB]/10 dark:hover:bg-[#2563EB]/20'
                            }`}
                          >
                            {pendingUserId === user.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              'Edit'
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={pendingUserId === user.id}
                            onClick={() =>
                              handleStatusChange(user, !user.is_active)
                            }
                            aria-label={
                              user.is_active
                                ? `Suspend ${userDisplayName(user)}'s account`
                              : `Activate ${userDisplayName(user)}'s account`
                            }
                            className={`px-3 py-1.5 rounded text-xs font-medium border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                              pendingUserId === user.id
                                ? 'border-[#CBD5E1] dark:border-[#30414D] text-[#64748B] dark:text-[#A6B4BF] bg-[#F5F7F8] dark:bg-[#101820]'
                                : user.is_active
                                  ? 'border-red-200 text-red-700 dark:border-red-800 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/20'
                                  : 'border-emerald-200 text-emerald-800 dark:border-emerald-800 dark:text-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/20'
                          }`}
                          >
                            {pendingUserId === user.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : user.is_active ? (
                              'Suspend'
                            ) : (
                              'Activate'
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                    {expandedUserId === user.id && (
                      <tr>
                        <td colSpan="6" className="px-5 py-3 border-t border-[#E2E8F0] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#0A141D]">
                          <div className="space-y-2">
                            <p className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] uppercase tracking-wider">
                              Audit history
                            </p>
                            {!auditHistory[user.id] ? (
                              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                                Loading audit history...
                              </p>
                            ) : auditHistory[user.id].length === 0 ? (
                              <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                                No role, organization, or account-status changes recorded.
                              </p>
                            ) : (
                              <ul className="space-y-1">
                                {auditHistory[user.id].map((entry, idx) => (
                                  <li key={idx} className="flex items-start gap-2 text-xs">
                                    <span className="text-[#64748B] dark:text-[#94A3B8]">
                                      {new Date(entry.changed_at).toLocaleDateString()}
                                    </span>
                                    <span className="text-[#102A43] dark:text-[#F2F6F8]">
                                      {entry.type === 'role'
                                        ? `Role changed: ${entry.previous_role} → ${entry.new_role}`
                                        : entry.type === 'organization'
                                          ? `Organization changed: ${
                                              entry.previous_organization_name || 'None'
                                            } → ${entry.new_organization_name || 'None'}`
                                          : `Account ${entry.new_is_active ? 'activated' : 'suspended'}`}
                                    </span>
                                    <span className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                                      by {entry.actor_label}{entry.reason ? ` — ${entry.reason}` : ''}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </>
                ))}
              </tbody>
            </table>
          </div>

          <div className="md:hidden space-y-3">
            {users.map((user) => (
              <div
                key={user.id}
                className="bg-white dark:bg-[#192630] border border-[#E2E8F0] dark:border-[#30414D] rounded-lg p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-[#102A43] dark:text-[#F2F6F8] break-words">
                      {userDisplayName(user)}
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-[#A6B4BF] break-words">
                      {userSecondaryInfo(user)}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                      user.is_active
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                        : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800'
                    }`}
                  >
                    {user.is_active ? 'Active' : 'Suspended'}
                  </span>
                </div>
                <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                  {userJurisdictionLabel(user)}
                </p>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#30414D]">
                  <span className="text-xs text-[#263746] dark:text-[#A6B4BF]">
                    {user.role}
                  </span>
                  {user.role === USER_ROLES.AUTHORITY ? (
                    <select
                      value={user.organization_id ?? ''}
                      onChange={(e) => handleOrganizationChange(user, e.target.value)}
                      disabled={assigningUserId === user.id}
                      aria-label={`Assign organization for ${userDisplayName(user)}`}
                      className="px-2 py-1 rounded text-xs border border-[#CBD5E1] dark:border-[#30414D] bg-white dark:bg-[#101820] text-[#102A43] dark:text-[#F2F6F8] max-w-[55%] disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <option value="">Not assigned</option>
                      {organizations.map((org) => (
                        <option key={org.id} value={org.id}>
                          {org.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                      {user.organization_name || 'No organization'}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={pendingUserId === user.id}
                    onClick={() => handleProfileEdit(user)}
                    aria-label={`Edit ${userDisplayName(user)}'s profile`}
                    className={`flex-1 py-1.5 rounded text-xs font-medium border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                      pendingUserId === user.id
                        ? 'border-[#CBD5E1] dark:border-[#30414D] text-[#64748B] dark:text-[#A6B4BF] bg-[#F5F7F8] dark:bg-[#101820]'
                        : 'border-[#2563EB] text-[#2563EB] hover:bg-[#2563EB]/10 dark:hover:bg-[#2563EB]/20'
                    }`}
                  >
                    {pendingUserId === user.id ? (
                      <Loader2 className="w-3 h-3 animate-spin mx-auto" />
                    ) : (
                      'Edit profile'
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={pendingUserId === user.id}
                    onClick={() =>
                      handleStatusChange(user, !user.is_active)
                    }
                    aria-label={
                      user.is_active
                        ? `Suspend ${userDisplayName(user)}'s account`
                        : `Activate ${userDisplayName(user)}'s account`
                    }
                    className={`flex-1 py-1.5 rounded text-xs font-medium border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                      pendingUserId === user.id
                        ? 'border-[#CBD5E1] dark:border-[#30414D] text-[#64748B] dark:text-[#A6B4BF] bg-[#F5F7F8] dark:bg-[#101820]'
                        : user.is_active
                          ? 'border-red-200 text-red-700 dark:border-red-800 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/20'
                          : 'border-emerald-200 text-emerald-800 dark:border-emerald-800 dark:text-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/20'
                    }`}
                  >
                    {pendingUserId === user.id ? (
                      <Loader2 className="w-3 h-3 animate-spin mx-auto" />
                    ) : user.is_active ? (
                      'Suspend account'
                    ) : (
                      'Activate account'
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={usersPage.page <= 1}
                onClick={() => goToPage(usersPage.page - 1)}
                className="px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-xs text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Prev
              </button>
              <span className="text-xs text-[#64748B] dark:text-[#A6B4BF]">
                Page {usersPage.page} of {totalPages} ({usersPage.count} users)
              </span>
              <button
                type="button"
                disabled={usersPage.page >= totalPages}
                onClick={() => goToPage(usersPage.page + 1)}
                className="px-3 py-1.5 rounded border border-[#CBD5E1] dark:border-[#30414D] bg-[#F5F7F8] dark:bg-[#101820] text-xs text-[#102A43] dark:text-[#F2F6F8] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Next
              </button>
            </div>
          )}

          {userActionError ? (
            <ErrorBanner
              title="Action failed"
              message={userActionError}
              onRetry={() => setUserActionError(null)}
            />
          ) : null}

          <ConfirmDialog
            open={confirmOpen}
            title={
              confirmAction === 'activate'
                ? 'Activate account'
                : confirmAction === 'suspend'
                  ? 'Suspend account'
                  : 'Change role'
            }
            message={
              confirmAction === 'activate'
                ? `Activate "${confirmTarget ? userDisplayName(confirmTarget) : 'this account'}" so they can access the platform again.`
                : confirmAction === 'suspend'
                  ? `Suspend "${confirmTarget ? userDisplayName(confirmTarget) : 'this account'}"? This will prevent the account from accessing the platform. Account data will not be deleted.`
                  : `Change "${confirmTarget ? userDisplayName(confirmTarget) : 'this account'}"'s role to "${confirmTarget?.pendingRole}"?`
            }
            confirmLabel={
              confirmAction === 'activate'
                ? 'Activate'
                : confirmAction === 'suspend'
                  ? 'Suspend'
                  : 'Change role'
            }
            cancelLabel="Cancel"
            destructive={confirmAction === 'suspend'}
            onConfirm={handleConfirm}
            onCancel={handleCancel}
          />
        </>
      )}
    </DashboardLayout>
  );
}
