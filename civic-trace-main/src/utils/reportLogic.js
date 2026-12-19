import { NIGERIAN_STATES, REPORT_STATUSES } from './civicConstants.js';

export function filterAndSortReports(reports, filters = {}) {
  const {
    query = '',
    category = '',
    status = '',
    state = '',
    location = '',
    sortBy = 'recent',
  } = filters;

  const q = query.trim().toLowerCase();
  const loc = location.trim().toLowerCase();

  const filtered = reports.filter((item) => {
    if (category && item.category !== category) return false;
    if (status && item.status !== status) return false;
    if (state && item.state !== state) return false;
    if (loc) {
      const locMatch =
        item.location.toLowerCase().includes(loc) ||
        item.lga.toLowerCase().includes(loc) ||
        item.state.toLowerCase().includes(loc);
      if (!locMatch) return false;
    }
    if (q) {
      const searchable = [
        item.reference,
        item.title,
        item.description,
        item.category,
        item.location,
        item.lga,
        item.state,
        item.assignedAgency || '',
      ]
        .join(' ')
        .toLowerCase();
      if (!searchable.includes(q)) return false;
    }
    return true;
  });

  const sorted = [...filtered];
  if (sortBy === 'supported') {
    sorted.sort((a, b) => b.supporters - a.supporters);
  } else if (sortBy === 'urgent') {
    const priorityRank = { High: 3, Medium: 2, Normal: 1 };
    sorted.sort(
      (a, b) =>
        (priorityRank[b.priority] || 1) - (priorityRank[a.priority] || 1) ||
        b.supporters - a.supporters
    );
  } else {
    sorted.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  return sorted;
}

export function validateReportForm(values) {
  const errors = {};
  const title = (values.title || '').trim();
  const description = (values.description || '').trim();
  const category = (values.category || '').trim();
  const state = (values.state || '').trim();
  const lga = (values.lga || '').trim();
  const location = (values.location || '').trim();

  if (title.length < 10) {
    errors.title = 'Enter a concise title of at least 10 characters.';
  }
  if (!category) {
    errors.category = 'Select an issue category so it routes to the right agency.';
  }
  if (description.length < 30) {
    errors.description = 'Provide at least 30 characters describing the issue and impact.';
  }
  if (!state) {
    errors.state = 'Select a state.';
  }
  if (!lga) {
    errors.lga = 'Select a Local Government Area.';
  }
  if (location.length < 5) {
    errors.location = 'Provide a street name or nearest recognizable landmark.';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateLoginForm(values) {
  const errors = {};
  const email = (values.email || '').trim();
  const password = values.password || '';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter a valid email address.';
  }
  if (password.length < 6) {
    errors.password = 'Password must be at least 6 characters.';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validateRegisterForm(values) {
  const errors = {};
  const fullName = (values.fullName || '').trim();
  const email = (values.email || '').trim();
  const password = values.password || '';
  const confirmPassword = values.confirmPassword || '';

  if (fullName.length < 2) {
    errors.fullName = 'Enter your full name.';
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter a valid email address.';
  }
  if (password.length < 8) {
    errors.password = 'Password must be at least 8 characters.';
  }
  if (password !== confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }
  const state = (values.state || '').trim();
  const lga = (values.lga || '').trim();
  const stateObj = NIGERIAN_STATES.find((s) => s.name === state);
  if (!stateObj) {
    errors.state = 'Select your state.';
  }
  if (!lga) {
    errors.lga = 'Select your Local Government Area.';
  } else if (!stateObj || !stateObj.lgas.includes(lga)) {
    errors.lga = 'Select a valid Local Government Area for your state.';
  }
  if (!values.acceptTerms) {
    errors.acceptTerms = 'You must agree to the CivicTrace Terms and Privacy Notice.';
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function validatePasswordResetRequestForm(values) {
  const errors = {};
  const email = (values.email || '').trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter a valid email address.';
  }
  return { isValid: Object.keys(errors).length === 0, errors };
}

export function validatePasswordResetConfirmForm(values) {
  const errors = {};
  const password = values.password || '';
  const confirmPassword = values.confirmPassword || '';
  if (password.length < 8) {
    errors.password = 'Password must be at least 8 characters.';
  }
  if (password !== confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }
  return { isValid: Object.keys(errors).length === 0, errors };
}

export function validateChangePasswordForm(values) {
  const errors = {};
  const currentPassword = values.currentPassword || '';
  const newPassword = values.newPassword || '';
  const newPasswordConfirm = values.newPasswordConfirm || '';
  if (!currentPassword) {
    errors.currentPassword = 'Enter your current password.';
  }
  if (newPassword.length < 8) {
    errors.newPassword = 'New password must be at least 8 characters.';
  }
  if (newPassword !== newPasswordConfirm) {
    errors.newPasswordConfirm = 'New passwords do not match.';
  }
  if (currentPassword && newPassword && currentPassword === newPassword) {
    errors.newPassword = 'New password must be different from your current password.';
  }
  return { isValid: Object.keys(errors).length === 0, errors };
}

export function validateProgressUpdate({ nextStatus, note, hasResolutionEvidence, currentStatus }) {
  const errors = {};
  if (!REPORT_STATUSES.includes(nextStatus)) {
    errors.nextStatus = 'Select a valid report status.';
  }
  if ((nextStatus === 'Rejected' || nextStatus === 'Needs Information') && (!note || note.trim().length < 15)) {
    errors.note = `A clear public explanation (at least 15 characters) is required when marking a report as ${nextStatus}.`;
  }
  if (nextStatus === 'Resolved' && !hasResolutionEvidence && currentStatus !== 'Resolved') {
    errors.evidence = 'Attach at least one resolution evidence photograph before closing as Resolved.';
  }
  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  };
}

export function computeResidentStats(reports, userId) {
  const mine = reports.filter((r) => r.reporterId === userId);
  return {
    total: mine.length,
    underReview: mine.filter((r) => r.status === 'Under Review' || r.status === 'Submitted' || r.status === 'Needs Information').length,
    inProgress: mine.filter((r) => r.status === 'In Progress' || r.status === 'Accepted').length,
    resolved: mine.filter((r) => r.status === 'Resolved').length,
    totalSupporters: mine.reduce((sum, r) => sum + (r.supporters || 0), 0),
  };
}

export function computeAuthorityStats(reports, agencyId) {
  const assigned = agencyId
    ? reports.filter((r) => r.assignedAgencyId === agencyId)
    : reports;
  return {
    totalAssigned: assigned.length,
    awaitingReview: assigned.filter((r) => r.status === 'Submitted' || r.status === 'Under Review' || r.status === 'Needs Information').length,
    inProgress: assigned.filter((r) => r.status === 'Accepted' || r.status === 'In Progress').length,
    resolved: assigned.filter((r) => r.status === 'Resolved').length,
    rejected: assigned.filter((r) => r.status === 'Rejected').length,
    byStatus: REPORT_STATUSES.map((status) => ({
      status,
      count: assigned.filter((r) => r.status === status).length,
    })),
  };
}

export function computeAdminStats(users, reports, organizations) {
  return {
    totalUsers: users.length,
    totalReports: reports.length,
    pendingOrgs: organizations.filter((o) => o.approvalStatus === 'Pending').length,
    approvedOrgs: organizations.filter((o) => o.approvalStatus === 'Approved').length,
    statusSummary: REPORT_STATUSES.map((status) => ({
      status,
      count: reports.filter((r) => r.status === status).length,
    })),
  };
}

export function generateReportRef(existingCount = 100) {
  const year = new Date().getFullYear();
  const suffix = String(8900 + existingCount + 1);
  return `CT-${year}-${suffix}`;
}

/**
 * Resolve a safe internal return path from router navigation state.
 *
 * `from` is typically the location object preserved by ProtectedRoute /
 * AuthRoute / ReportDetailsPage via `state.from`, but a plain string path is
 * also accepted. Returns a normalized internal path (pathname + search + hash)
 * when it is safe to navigate to, or null when it is missing or unsafe.
 *
 * Safety rules (open-redirect prevention for same-origin navigation):
 * - Must be a non-empty string.
 * - Must start with a single "/" (an internal path). This inherently excludes
 *   absolute URLs (https://...), scheme URLs (javascript:...), and other
 *   external destinations, none of which begin with "/".
 * - Must not start with "//" (protocol-relative "//host") or "/\" (a backslash
 *   that browsers may normalize to "//host"), which can resolve to an external
 *   origin.
 *
 * A valid query string and hash are preserved because they are concatenated
 * from the location object after the pathname.
 */
export function resolvePostLoginPath(from) {
  if (!from) return null;

  let candidate;
  if (typeof from === 'string') {
    candidate = from;
  } else if (typeof from === 'object') {
    const pathname = typeof from.pathname === 'string' ? from.pathname : '';
    const search = typeof from.search === 'string' ? from.search : '';
    const hash = typeof from.hash === 'string' ? from.hash : '';
    candidate = `${pathname}${search}${hash}`;
  } else {
    return null;
  }

  if (typeof candidate !== 'string' || candidate.length === 0) return null;

  // Must be a same-origin internal path: a single leading "/".
  if (candidate[0] !== '/') return null;
  // Reject protocol-relative ("//host") and backslash-normalized ("/\host")
  // forms that browsers can resolve to an external origin.
  if (candidate[1] === '/' || candidate[1] === '\\') return null;

  return candidate;
}

/**
 * Build the Explore Reports URL from a landing-page search submission.
 *
 * Preserves the existing behavior: the keyword uses the `q` parameter and the
 * selected category is passed via the `category` parameter using the backend
 * category slug (not the display label), so ExploreReportsPage and the backend
 * category filter (category__slug) receive a compatible value.
 */
export function buildExploreSearchUrl(searchQuery = '', categorySlug = '') {
  const params = new URLSearchParams();
  const q = (searchQuery || '').trim();
  if (q) {
    params.set('q', q);
  }
  if (categorySlug) {
    params.set('category', categorySlug);
  }
  const qs = params.toString();
  return qs ? `/reports?${qs}` : '/reports';
}
