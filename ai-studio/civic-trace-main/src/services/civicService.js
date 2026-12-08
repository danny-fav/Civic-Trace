/**
 * CivicTrace Frontend Service Layer
 * ---------------------------------------------------------------------------
 * Centralized API client for the Django REST Framework backend.
 *
 * All requests include `credentials: 'include'` so the HttpOnly refresh
 * token cookie is sent with login, refresh, logout, and authenticated
 * endpoints. Access tokens are sent via `Authorization: Bearer <token>`.
 *
 * CSRF tokens are obtained from GET /api/v1/auth/csrf-token/ and sent
 * as the `X-CSRFToken` header on login, refresh, and logout requests.
 *
 * Automatic access-token refresh: if a request returns 401, the client
 * attempts to refresh via POST /api/v1/auth/refresh/ and retries once.
 * Concurrent 401s share a single refresh promise so only one refresh
 * request is ever in flight.
 *
 * Configure the base URL via VITE_API_BASE_URL in .env (defaults to /api/v1).
 */

export const API_BASE_URL = import.meta.env?.VITE_API_BASE_URL || '/api/v1';

export function buildDjangoEndpoint(path) {
  return `${API_BASE_URL}${path}`;
}

/**
 * Module-level refresh handler set by AppStateContext.
 * When a request receives 401, this handler is invoked to refresh the
 * access token. Returns the new access token string, or throws if
 * refresh fails.
 */
let refreshAuthHandler = null;

export function setRefreshAuthHandler(handler) {
  refreshAuthHandler = handler;
}

/**
 * In-flight refresh promise dedup. While a refresh is in progress, all
 * concurrent 401s wait on this same promise instead of triggering
 * additional refresh requests.
 */
let refreshPromise = null;

/**
 * Obtain a CSRF token from the backend.
 * Returns the token string. Does not require authentication.
 */
export async function getCsrfToken() {
  const response = await fetch(buildDjangoEndpoint('/auth/csrf-token/'), {
    method: 'GET',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    const error = new Error(`CSRF token request failed with status ${response.status}`);
    error.status = response.status;
    throw error;
  }
  const data = await response.json();
  return data.csrfToken;
}

/**
 * Create request headers. When using FormData (file uploads), the browser
 * sets the multipart Content-Type with boundary automatically, so we do not
 * set it manually here.
 */
function createHeaders(contentType = 'application/json', authToken = null, csrfToken = null) {
  const headers = {};
  if (contentType) {
    headers['Content-Type'] = contentType;
  }
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  if (csrfToken) {
    headers['X-CSRFToken'] = csrfToken;
  }
  return headers;
}

/**
 * Centralized fetch wrapper with JSON parsing and error handling.
 *
 * On 401 responses, attempts an automatic access-token refresh via the
 * configured refresh handler, then retries the original request once.
 * Concurrent 401s are deduplicated via a shared refresh promise.
 *
 * Does not retry indefinitely. If refresh fails or no handler is
 * configured, the original error is thrown.
 */
async function request(path, { method = 'GET', body, authToken, contentType = 'application/json', csrfToken, skipRefresh = false } = {}) {
  const url = buildDjangoEndpoint(path);
  const options = {
    method,
    credentials: 'include',
    headers: createHeaders(contentType, authToken, csrfToken),
  };
  if (body !== undefined) {
    options.body = body;
  }

  const response = await fetch(url, options);
  const responseText = await response.text();

  let data;
  try {
    data = responseText ? JSON.parse(responseText) : null;
  } catch {
    data = null;
  }

  if (!response.ok) {
    // Handle 401 with automatic refresh + single retry.
    if (response.status === 401 && !skipRefresh && refreshAuthHandler && !refreshPromise) {
      refreshPromise = (async () => {
        try {
          const newToken = await refreshAuthHandler();
          return newToken;
        } finally {
          refreshPromise = null;
        }
      })();

      try {
        const newAccessToken = await refreshPromise;
        // Retry the original request with the new access token.
        const retryResponse = await fetch(url, {
          method,
          credentials: 'include',
          headers: createHeaders(contentType, newAccessToken, csrfToken),
          ...(body !== undefined ? { body } : {}),
        });
        const retryText = await retryResponse.text();
        let retryData;
        try {
          retryData = retryText ? JSON.parse(retryText) : null;
        } catch {
          retryData = null;
        }
        if (!retryResponse.ok) {
          const error = new Error(retryData?.detail || retryData?.error || `Request failed with status ${retryResponse.status}`);
          error.status = retryResponse.status;
          error.data = retryData;
          throw error;
        }
        return retryData;
      } catch (refreshError) {
        // Refresh failed; clear in-flight and propagate.
        refreshPromise = null;
        throw refreshError;
      }
    }

    const error = new Error(data?.detail || data?.error || `Request failed with status ${response.status}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

/* ---------------------------------------------------------------- */
/*  Authentication                                                  */
/* ---------------------------------------------------------------- */

export const authApi = {
  /**
   * Obtain a CSRF token before login/refresh/logout.
   */
  csrf: () => getCsrfToken(),

  /**
   * Authenticate a user and issue access + refresh tokens.
   * Requires CSRF token header.
   * Returns { access: "<JWT>" }; refresh token is set in HttpOnly cookie.
   */
  login: (credentials, csrfToken) =>
    request('/auth/login/', {
      method: 'POST',
      body: JSON.stringify(credentials),
      authToken: null,
      csrfToken,
    }),

  /**
   * Register a new resident account. No CSRF required.
   * Returns { detail: "Account created successfully." }.
   */
  register: (credentials) =>
    request('/auth/register/', {
      method: 'POST',
      body: JSON.stringify(credentials),
    }),

  /**
   * Rotate refresh token and issue a new access token.
   * Requires CSRF token header. Reads refresh token from HttpOnly cookie.
   * Returns { access: "<JWT>" }; new refresh token set in HttpOnly cookie.
   */
  refresh: (csrfToken) =>
    request('/auth/refresh/', {
      method: 'POST',
      authToken: null,
      csrfToken,
    }),

  /**
   * Log out the authenticated user.
   * Requires CSRF token header and valid access token.
   * Clears the refresh cookie.
   */
  logout: (authToken, csrfToken) =>
    request('/auth/logout/', {
      method: 'POST',
      authToken,
      csrfToken,
      skipRefresh: true, // Never auto-refresh a logout request
    }),

  /**
   * Retrieve the current authenticated user's profile.
   * Requires valid access token.
   */
  me: (authToken) =>
    request('/auth/me/', {
      method: 'GET',
      authToken,
    }),

  /**
   * Update the current authenticated user's editable profile fields
   * (name, state, lga). Protected fields are rejected by the backend.
   * Requires valid access token. Returns the updated profile.
   */
  meUpdate: (updates, authToken) =>
    request('/auth/me/', {
      method: 'PATCH',
      body: JSON.stringify(updates),
      authToken,
    }),
};

/* ---------------------------------------------------------------- */
/*  Reports                                                         */
/* ---------------------------------------------------------------- */

export const reportsApi = {
  list: (params = {}, authToken = null) => {
    const query = new URLSearchParams(params).toString();
    const path = query ? `/reports/?${query}` : '/reports/';
    return request(path, { method: 'GET', authToken });
  },

  get: (reportId, authToken = null) =>
    request(`/reports/${reportId}/`, { method: 'GET', authToken }),

  create: (reportData, authToken = null) =>
    request('/reports/', { method: 'POST', body: JSON.stringify(reportData), authToken }),

  uploadPhotos: (reportId, formData, authToken = null) =>
    request(`/reports/${reportId}/photos/`, {
      method: 'POST',
      body: formData,
      contentType: undefined, // Let the browser set multipart boundary
      authToken,
    }),

  /**
   * Partially update a resident's own Submitted report.
   * PATCH /api/v1/reports/<id>/ — backend enforces ownership and status.
   * Only backend-permitted fields are sent: title, description, category
   * (slug), state, lga, location, latitude, longitude.
   */
  update: (reportId, updates, authToken = null) =>
    request(`/reports/${reportId}/`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
      authToken,
    }),

  updateStatus: (reportId, updates, authToken = null) =>
    request(`/reports/${reportId}/status/`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
      authToken,
    }),

  addComment: (reportId, commentData, authToken = null) =>
    request(`/reports/${reportId}/comments/`, {
      method: 'POST',
      body: JSON.stringify(commentData),
      authToken,
    }),

  toggleSupport: (reportId, authToken = null) =>
    request(`/reports/${reportId}/support/`, { method: 'POST', authToken }),

  comments: (reportId, authToken = null) =>
    request(`/reports/${reportId}/comments/`, { method: 'GET', authToken }),

  flag: (reportId, reason, authToken = null) =>
    request(`/reports/${reportId}/flag/`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
      authToken,
    }),

  /**
   * List reports submitted by the authenticated resident.
   * GET /api/v1/reports/mine/ — ownership is enforced server-side by the
   * backend; the frontend only passes the resident's access token.
   * Accepts optional query params (e.g. { page }) for pagination.
   */
  mine: (params = {}, authToken = null) => {
    const query = new URLSearchParams(params).toString();
    const path = query ? `/reports/mine/?${query}` : `/reports/mine/`;
    return request(path, { method: 'GET', authToken });
  },
};

/**
 * Admin report management APIs.
 *
 * All endpoints require the platform administrator role
 * (IsPlatformAdmin). The backend enforces authorization authoritatively;
 * the frontend simply requests admin-scoped data and actions.
 *
 * NOTE: PATCH /api/v1/admin/reports/<id>/assignment/ exists on the
 * backend, but there is no organization-list endpoint to populate a
 * trustworthy organization selector. Assignment UI is therefore deferred
 * until a backend organization source is available.
 */
export const adminReportsApi = {
  /**
   * List reports for admin moderation.
   * GET /api/v1/reports/ — supports category, status, state, lga, search,
   * ordering, and page query params. Returns the standard paginated
   * envelope using ReportListSerializer fields.
   */
  list: (params = {}, authToken = null) => {
    const query = new URLSearchParams(params).toString();
    const path = query ? `/reports/?${query}` : `/reports/`;
    return request(path, { method: 'GET', authToken });
  },

  /**
   * List report flags for admin moderation.
   * GET /api/v1/admin/reports/flags/ — paginated. Each result contains
   * { id, reference, reason, created_at }; no flagger or reporter PII.
   */
  flags: (authToken = null, page = 1) => {
    const query = page > 1 ? `?page=${page}` : '';
    return request(`/admin/reports/flags/${query}`, {
      method: 'GET',
      authToken,
    });
  },

  /**
   * Update a report's status (platform admin only).
   * PATCH /api/v1/admin/reports/<id>/status/ — body { new_status, reason? }.
   * Reason required for "Needs Information" and "Rejected". Admins may
   * reopen Resolved/Rejected to Under Review.
   */
  updateStatus: (reportId, updates, authToken = null) =>
    request(`/admin/reports/${reportId}/status/`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
      authToken,
    }),
};

/* ---------------------------------------------------------------- */
/*  Admin Users                                                     */
/* ---------------------------------------------------------------- */

/**
 * Admin user management APIs.
 *
 * Stage 4F.8.3a: read-only listing. Stage 4F.8.3e adds account-status
 * changes (activate/suspend) via the backend endpoint approved in
 * Stage 4F.8.3d, which enforces self-deactivation protection,
 * last-active-administrator protection, and audit logging.
 */
export const adminUsersApi = {
  /**
   * List users for platform administrators.
   * GET /api/v1/admin/users/ — supports search, role, is_active,
   * page, page_size, and ordering query params.
   */
  list: (params = {}, authToken = null) => {
    const query = new URLSearchParams(params).toString();
    const path = query ? `/admin/users/?${query}` : `/admin/users/`;
    return request(path, { method: 'GET', authToken });
  },

  /**
   * Activate or suspend a user account.
   * PATCH /api/v1/admin/users/<id>/status/ — sends { is_active: boolean }.
   * Returns the updated user representation.
   */
  updateStatus: (userId, isActive, authToken = null) =>
    request(`/admin/users/${userId}/status/`, {
      method: 'PATCH',
      body: JSON.stringify({ is_active: isActive }),
      authToken,
    }),

  /**
   * Change a user's role.
   * PATCH /api/v1/admin/users/<id>/role/ — sends { role: string }.
   * Returns the updated user representation.
   */
  updateRole: (userId, role, authToken = null) =>
    request(`/admin/users/${userId}/role/`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
      authToken,
    }),

  /**
   * Get detailed information about a single user.
   * GET /api/v1/admin/users/<id>/ — returns the user representation.
   */
  getUserDetail: (userId, authToken = null) =>
    request(`/admin/users/${userId}/`, {
      method: 'GET',
      authToken,
    }),

  /**
   * Update a user's editable profile fields.
   * PATCH /api/v1/admin/users/<id>/profile/ — sends { name, state, lga }.
   * Returns the updated user representation.
   */
  updateUserProfile: (userId, fields, authToken = null) =>
    request(`/admin/users/${userId}/profile/`, {
      method: 'PATCH',
      body: JSON.stringify(fields),
      authToken,
    }),

  /**
   * Get role-change and account-status audit history for a user.
   * GET /api/v1/admin/users/<id>/audit-history/ — returns { history: [...] }.
   */
  getUserAuditHistory: (userId, authToken = null) =>
    request(`/admin/users/${userId}/audit-history/`, {
      method: 'GET',
      authToken,
    }),
};

/* ---------------------------------------------------------------- */
/*  Admin Organizations                                             */
/* ---------------------------------------------------------------- */

/**
 * Admin organization management APIs.
 *
 * All endpoints require the platform administrator role
 * (IsPlatformAdmin). The backend enforces authorization authoritatively.
 *
 * Approval status values use the backend's lowercase form:
 * "pending", "approved", "rejected". Once approved or rejected, an
 * organization's status cannot be changed back to pending.
 */
export const organizationsApi = {
  /**
   * List organizations for platform administrators.
   * GET /api/v1/admin/organizations/ — supports search, approval_status,
   * ordering, page, and page_size query params. Returns the standard
   * paginated envelope using OrganizationSerializer fields.
   */
  list: (params = {}, authToken = null) => {
    const query = new URLSearchParams(params).toString();
    const path = query ? `/admin/organizations/?${query}` : '/admin/organizations/';
    return request(path, { method: 'GET', authToken });
  },

  /**
   * Get detailed information about a single organization.
   * GET /api/v1/admin/organizations/<id>/ — returns organization fields
   * plus an authority_users array.
   */
  getDetail: (orgId, authToken = null) =>
    request(`/admin/organizations/${orgId}/`, { method: 'GET', authToken }),

  /**
   * Update permitted organization fields.
   * PATCH /api/v1/admin/organizations/<id>/ — sends any of:
   * name, state, contact_email, contact_phone, headquarters, sectors.
   * Protected fields (code, approval_status, timestamps) are rejected.
   * Returns the updated organization representation.
   */
  updateDetail: (orgId, fields, authToken = null) =>
    request(`/admin/organizations/${orgId}/`, {
      method: 'PATCH',
      body: JSON.stringify(fields),
      authToken,
    }),

  /**
   * Approve or reject a pending organization.
   * PATCH /api/v1/admin/organizations/<id>/approval/ — sends
   * { approval_status: "approved" | "rejected" }.
   * Only pending organizations can be decided; decided status is final.
   * Returns the updated organization representation.
   */
  updateApproval: (orgId, approvalStatus, authToken = null) =>
    request(`/admin/organizations/${orgId}/approval/`, {
      method: 'PATCH',
      body: JSON.stringify({ approval_status: approvalStatus }),
      authToken,
    }),
};

/* ---------------------------------------------------------------- */
/*  Admin Stats                                                     */
/* ---------------------------------------------------------------- */

/**
 * Admin dashboard statistics APIs.
 *
 * Each method fetches a single paginated list with `page_size=1` so the
 * backend returns the accurate total `count` without transferring full
 * records. The page composes these calls in parallel via Promise.all.
 */
export const adminStatsApi = {
  /**
   * Get total user count for the admin dashboard.
   * GET /api/v1/admin/users/?page_size=1 — reads the paginated `count` field.
   */
  getUserCount: (authToken = null) =>
    adminUsersApi.list({ page_size: 1 }, authToken).then((res) => res.count),

  /**
   * Get total report count for the admin dashboard.
   * GET /api/v1/reports/?page_size=1 — reads the paginated `count` field.
   */
  getReportCount: (authToken = null) =>
    adminReportsApi.list({ page_size: 1 }, authToken).then((res) => res.count),

  /**
   * Get organization count filtered by approval status.
   * GET /api/v1/admin/organizations/?approval_status=<status>&page_size=1
   */
  getOrgCountByApprovalStatus: (approvalStatus, authToken = null) =>
    organizationsApi
      .list({ approval_status: approvalStatus, page_size: 1 }, authToken)
      .then((res) => res.count),

  /**
   * Get report count filtered by status.
   * GET /api/v1/reports/?status=<status>&page_size=1
   */
  getReportCountByStatus: (status, authToken = null) =>
    adminReportsApi.list({ status, page_size: 1 }, authToken).then(
      (res) => res.count
    ),

  /**
   * Get total flag count for the admin dashboard.
   * GET /api/v1/admin/reports/flags/ — reads the paginated `count` field.
   */
  getFlagCount: (authToken = null) =>
    adminReportsApi.flags(authToken, 1).then((res) => res.count),
};

/* ---------------------------------------------------------------- */
/*  Authority                                                       */
/* ---------------------------------------------------------------- */

/**
 * Authority report APIs.
 *
 * The backend scopes results to the authenticated authority user's
 * organization (assigned_agency). The frontend must not duplicate or weaken
 * this boundary — it simply requests the authority-scoped list and renders
 * whatever the backend returns.
 */
export const authorityReportsApi = {
  list: (page = 1, authToken = null) => {
    const query = page > 1 ? `?page=${page}` : '';
    return request(`/authority/reports/${query}`, {
      method: 'GET',
      authToken,
    });
  },

  /**
   * List organization-scoped report status-change history.
   * GET /authority/reports/activity/?page=N (paginated, newest-first).
   */
  activity: (page = 1, authToken = null) => {
    const query = page > 1 ? `?page=${page}` : '';
    return request(`/authority/reports/activity/${query}`, {
      method: 'GET',
      authToken,
    });
  },

  updateStatus: (reportId, payload, authToken = null) =>
    request(`/authority/reports/${reportId}/status/`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      authToken,
    }),
};

/* ---------------------------------------------------------------- */
/*  Categories                                                      */
/* ---------------------------------------------------------------- */

export const categoriesApi = {
  list: (authToken = null) =>
    request('/categories/', { method: 'GET', authToken }),

  create: (categoryData, authToken = null) =>
    request('/categories/', { method: 'POST', body: JSON.stringify(categoryData), authToken }),
};
