/**
 * Report API Mapping Utilities
 * ---------------------------------------------------------------------------
 * Transforms between the Django backend serializers and the frontend
 * presentation format.
 *
 * Backend ReportListSerializer fields (GET /api/v1/reports/):
 *   id, reference, title, description, category_name, category_slug,
 *   status, priority, state, lga, location, latitude, longitude,
 *   reporter_display, supporters_count, supported_by_me, created_at
 *
 * Backend ReportDetailSerializer fields (GET /api/v1/reports/<int:id>/):
 *   reference, title, description, category_name, category_slug,
 *   status, priority, state, lga, location, latitude, longitude,
 *   reporter_display, photos, supporters_count, supported_by_me,
 *   created_at, updated_at
 *   (Note: detail serializer does not include `id`; the caller already
 *   has it from the URL parameter.)
 *
 * Backend ReportPhotoSerializer fields (nested in detail or GET .../photos/):
 *   id, image_url, caption, uploaded_at
 *
 * Frontend expects:
 *   id, reference, title, description, category, categorySlug, status,
 *   priority, state, lga, location, coordinates { lat, lng },
 *   createdAt, updatedAt, supporters, supportedByMe, reporterDisplay,
 *   photos [{ id, url, caption, uploadedAt }]
 */

function mapCoordinates(latitude, longitude) {
  if (latitude != null && longitude != null) {
    return { lat: Number(latitude), lng: Number(longitude) };
  }
  return null;
}

export function mapReportFromApi(apiReport) {
  const photos = Array.isArray(apiReport.photos)
    ? apiReport.photos.map(mapPhotoFromApi)
    : [];
  const resolutionEvidence = Array.isArray(apiReport.resolution_photos)
    ? apiReport.resolution_photos.map(mapPhotoFromApi)
    : [];
  return {
    id: apiReport.id,
    reference: apiReport.reference,
    title: apiReport.title,
    description: apiReport.description,
    category: apiReport.category_name,
    categorySlug: apiReport.category_slug,
    slaHours: apiReport.category_sla_hours ?? null,
    status: apiReport.status,
    priority: apiReport.priority,
    state: apiReport.state,
    lga: apiReport.lga,
    location: apiReport.location,
    coordinates: mapCoordinates(apiReport.latitude, apiReport.longitude),
    createdAt: apiReport.created_at,
    updatedAt: apiReport.updated_at ?? null,
    supporters: apiReport.supporters_count,
    supportedByMe: apiReport.supported_by_me,
    reporterDisplay: apiReport.reporter_display,
    assignedAgencyId: apiReport.assigned_agency_id ?? null,
    assignedAgencyName: apiReport.assigned_agency_name ?? null,
    isHidden: Boolean(apiReport.is_hidden),
    photos,
    resolutionEvidence,
  };
}

export function mapPhotoFromApi(apiPhoto) {
  return {
    id: apiPhoto.id,
    url: apiPhoto.image_url,
    caption: apiPhoto.caption,
    uploadedAt: apiPhoto.uploaded_at,
  };
}

/**
 * Map a lightweight marker from GET /api/v1/reports/map/.
 * Backend ReportMapMarkerSerializer fields: id, reference, title,
 * category_name, category_slug, status, priority, state, lga, location,
 * latitude, longitude, supporters_count, created_at. Reporter identity is
 * never included.
 */
export function mapReportMarkerFromApi(apiMarker) {
  return {
    id: apiMarker.id,
    reference: apiMarker.reference,
    title: apiMarker.title,
    category: apiMarker.category_name,
    categorySlug: apiMarker.category_slug,
    status: apiMarker.status,
    priority: apiMarker.priority,
    state: apiMarker.state,
    lga: apiMarker.lga,
    location: apiMarker.location,
    coordinates: mapCoordinates(apiMarker.latitude, apiMarker.longitude),
    supporters: apiMarker.supporters_count ?? 0,
    createdAt: apiMarker.created_at,
  };
}

/**
 * Map a comment from the backend ReportCommentSerializer.
 * Backend fields: id, author_display ("Resident"), body, created_at.
 * The author's real identity is never exposed; author_display is always
 * the constant "Resident".
 */
export function mapCommentFromApi(apiComment) {
  return {
    id: apiComment.id,
    author: apiComment.author_display || 'Resident',
    body: apiComment.body,
    createdAt: apiComment.created_at,
  };
}

/**
 * Map a report detail response (GET /api/v1/reports/<int:id>/).
 *
 * The detail serializer does not include the report's `id` field, so the
 * caller must supply the id used in the request (from the URL parameter).
 * Photos are included in the detail response; no separate photo request
 * is needed.
 */
export function mapReportDetailFromApi(apiReport, reportId) {
  return {
    id: reportId,
    reference: apiReport.reference,
    title: apiReport.title,
    description: apiReport.description,
    category: apiReport.category_name,
    categorySlug: apiReport.category_slug,
    slaHours: apiReport.category_sla_hours ?? null,
    status: apiReport.status,
    priority: apiReport.priority,
    state: apiReport.state,
    lga: apiReport.lga,
    location: apiReport.location,
    coordinates: mapCoordinates(apiReport.latitude, apiReport.longitude),
    createdAt: apiReport.created_at,
    updatedAt: apiReport.updated_at,
    supporters: apiReport.supporters_count,
    supportedByMe: apiReport.supported_by_me,
    reporterDisplay: apiReport.reporter_display,
    assignedAgencyId: apiReport.assigned_agency_id ?? null,
    assignedAgencyName: apiReport.assigned_agency_name ?? null,
    isHidden: Boolean(apiReport.is_hidden),
    photos: Array.isArray(apiReport.photos)
      ? apiReport.photos.map(mapPhotoFromApi)
      : [],
    resolutionPhotos: Array.isArray(apiReport.resolution_photos)
      ? apiReport.resolution_photos.map(mapPhotoFromApi)
      : [],
    statusHistory: Array.isArray(apiReport.status_history)
      ? apiReport.status_history.map(mapTimelineEntryFromApi)
      : [],
  };
}

/**
 * Map a public report timeline entry from ReportTimelineEntrySerializer.
 */
export function mapTimelineEntryFromApi(apiEntry) {
  return {
    previousStatus: apiEntry.previous_status,
    newStatus: apiEntry.new_status,
    reason: apiEntry.reason || '',
    changedAt: apiEntry.changed_at,
    actorLabel: apiEntry.actor_label || 'System',
  };
}

/**
 * Map an organization from OrganizationSerializer (authority profile).
 */
export function mapOrganizationFromApi(apiOrg) {
  return {
    id: apiOrg.id,
    name: apiOrg.name,
    code: apiOrg.code,
    state: apiOrg.state || '',
    sectors: Array.isArray(apiOrg.sectors) ? apiOrg.sectors : [],
    approvalStatus: apiOrg.approval_status || 'pending',
    contactEmail: apiOrg.contact_email || '',
    contactPhone: apiOrg.contact_phone || '',
    headquarters: apiOrg.headquarters || '',
    submittedAt: apiOrg.submitted_at || null,
    createdAt: apiOrg.created_at || null,
    updatedAt: apiOrg.updated_at || null,
    authorityCount: apiOrg.authority_count ?? null,
  };
}

export function mapCategoryFromApi(apiCategory) {
  return {
    id: apiCategory.id,
    slug: apiCategory.slug,
    name: apiCategory.name,
    description: apiCategory.description,
    slaHours: apiCategory.sla_hours,
    isActive: apiCategory.is_active,
    leadAgency: apiCategory.lead_agency,
  };
}

/**
 * Build the JSON payload for POST /api/v1/reports/.
 *
 * Maps frontend form fields to the backend ReportCreateSerializer contract.
 * The backend expects the category slug (not the display label).
 * Photos are NOT included here; they are uploaded separately via the
 * photo endpoint after the report is created.
 */
export function buildReportCreatePayload(formData) {
  return {
    title: formData.title.trim(),
    description: formData.description.trim(),
    category: formData.category,
    state: formData.state,
    lga: formData.lga,
    location: formData.location.trim(),
    latitude: formData.latitude,
    longitude: formData.longitude,
  };
}

/**
 * Build a FormData object for POST /api/v1/reports/<int:id>/photos/.
 *
 * Contains:
 *   image: the original File object
 *   caption: only if a non-empty caption is provided
 *
 * The browser sets the multipart Content-Type with boundary automatically;
 * the API client must NOT set it manually.
 */
export function buildPhotoFormData(photo) {
  const formData = new FormData();
  formData.append('image', photo.file);
  if (photo.caption && photo.caption.trim()) {
    formData.append('caption', photo.caption.trim());
  }
  return formData;
}

export function buildReportListParams(filters, page) {
  const params = new URLSearchParams();

  if (filters.search && filters.search.trim()) {
    params.set('search', filters.search.trim());
  }
  if (filters.category) {
    params.set('category', filters.category);
  }
  if (filters.status) {
    params.set('status', filters.status);
  }
  if (filters.state) {
    params.set('state', filters.state);
  }
  if (filters.lga) {
    params.set('lga', filters.lga);
  }

  if (page > 1) {
    params.set('page', String(page));
  }

  // The backend supports only '-created_at' and 'created_at' ordering.
  // Always request newest-first so pagination is consistent; client-side
  // sorts (supported/urgent) reorder within the current page only.
  params.set('ordering', '-created_at');

  return params;
}

/**
 * Apply a client-side sort to the current page of reports.
 *
 * The backend only supports server-side ordering by -created_at. The
 * "supported" and "urgent" sort options are therefore applied client-side
 * to the already-fetched page results. This means they reorder only the
 * current page, not the entire dataset across all pages.
 */
export function sortReportsClientSide(reports, sortBy) {
  const sorted = [...reports];

  if (sortBy === 'supported') {
    sorted.sort((a, b) => b.supporters - a.supporters);
  } else if (sortBy === 'urgent') {
    const priorityRank = { Critical: 4, High: 3, Normal: 2, Medium: 1, Low: 0 };
    sorted.sort(
      (a, b) =>
        (priorityRank[b.priority] ?? 2) - (priorityRank[a.priority] ?? 2) ||
        b.supporters - a.supporters
    );
  }

  return sorted;
}

/**
 * Map a status-history entry from
 * GET /api/v1/authority/reports/activity/.
 *
 * `report_id` is the integer primary key used for authority report-detail
 * navigation; `report_reference` is a display-only public label and must
 * never be used as the route identifier.
 */
export function mapReportActivityFromApi(apiEntry) {
  return {
    reportId: apiEntry.report_id,
    reference: apiEntry.report_reference,
    title: apiEntry.report_title,
    previousStatus: apiEntry.previous_status,
    newStatus: apiEntry.new_status,
    reason: apiEntry.reason ?? '',
    changedAt: apiEntry.changed_at,
    actorLabel: apiEntry.actor_label,
  };
}

/**
 * Normalize a paginated list response into a predictable shape.
 * Missing or non-numeric fields fall back safely.
 */
/**
 * Map a flag from the backend ReportFlagAdminSerializer.
 * Backend fields: id, report_id, reference, report_title, report_is_hidden,
 * reason, status, resolution_note, resolved_at, resolved_by_label, created_at.
 * Never exposes flagger or reporter identity.
 */
export function mapReportFlagFromApi(apiFlag) {
  return {
    id: apiFlag.id,
    reportId: apiFlag.report_id,
    reference: apiFlag.reference,
    reportTitle: apiFlag.report_title || '',
    reportIsHidden: Boolean(apiFlag.report_is_hidden),
    reason: apiFlag.reason,
    status: apiFlag.status || 'pending',
    resolutionNote: apiFlag.resolution_note || '',
    resolvedAt: apiFlag.resolved_at || null,
    resolvedByLabel: apiFlag.resolved_by_label || null,
    createdAt: apiFlag.created_at,
  };
}

/**
 * Map a moderation audit event from the backend ReportModerationEventSerializer.
 */
export function mapModerationEventFromApi(apiEvent) {
  return {
    id: apiEvent.id,
    reportId: apiEvent.report_id,
    reference: apiEvent.report_reference,
    reportTitle: apiEvent.report_title,
    flagId: apiEvent.flag_id ?? null,
    action: apiEvent.action,
    note: apiEvent.note || '',
    actorLabel: apiEvent.actor_label || 'System',
    createdAt: apiEvent.created_at,
  };
}

/**
 * Normalize a paginated list response into a predictable shape.
 * Missing or non-numeric fields fall back safely.
 */
export function normalizePagedResponse(data, fallbackPage = 1) {
  const results = Array.isArray(data?.results) ? data.results : [];
  const totalPages = Number.isFinite(data?.total_pages) ? data.total_pages : 0;
  const page = Number.isFinite(data?.page) ? data.page : fallbackPage;
  const count = Number.isFinite(data?.count) ? data.count : results.length;
  return {
    results,
    count,
    page,
    total_pages: totalPages,
    page_size: Number.isFinite(data?.page_size) ? data.page_size : 20,
    hasNext: page < totalPages,
    hasPrev: page > 1,
  };
}

/**
 * Format an ISO timestamp for display. Returns '' for missing/invalid input
 * so callers can fall back without rendering "Invalid Date".
 */
export function formatActivityTimestamp(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}