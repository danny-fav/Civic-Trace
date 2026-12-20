import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mapReportFromApi,
  mapReportMarkerFromApi,
  mapReportDetailFromApi,
  mapPhotoFromApi,
  mapCommentFromApi,
  mapCategoryFromApi,
  mapReportFlagFromApi,
  mapModerationEventFromApi,
  mapTimelineEntryFromApi,
  mapOrganizationFromApi,
  buildReportCreatePayload,
  buildPhotoFormData,
  buildReportListParams,
  sortReportsClientSide,
  mapReportActivityFromApi,
  normalizePagedResponse,
  formatActivityTimestamp,
} from './reportApiMapping.js';

const sampleApiReport = {
  id: 42,
  reference: 'CT-2025-0001',
  title: 'Collapsed drainage culvert on Admiralty Way',
  description: 'Stagnant runoff across two lanes causing gridlock.',
  category_name: 'Drainage and flooding',
  category_slug: 'drainage',
  status: 'In Progress',
  priority: 'High',
  state: 'Lagos State',
  lga: 'Eti-Osa',
  location: 'Admiralty Way, Lekki Phase 1',
  latitude: 6.4474,
  longitude: 3.4723,
  reporter_display: 'Resident',
  supporters_count: 284,
  supported_by_me: false,
  created_at: '2025-01-15T10:30:00Z',
};

const sampleApiPhoto = {
  id: 7,
  image_url: 'http://localhost:8000/media/report_photos/2025/01/15/img.jpg',
  caption: 'Drainage blocked with debris',
  uploaded_at: '2025-01-15T11:00:00Z',
};

const sampleApiDetail = {
  reference: 'CT-2025-0001',
  title: 'Collapsed drainage culvert on Admiralty Way',
  description: 'Stagnant runoff across two lanes causing gridlock.',
  category_name: 'Drainage and flooding',
  category_slug: 'drainage',
  status: 'In Progress',
  priority: 'High',
  state: 'Lagos State',
  lga: 'Eti-Osa',
  location: 'Admiralty Way, Lekki Phase 1',
  latitude: 6.4474,
  longitude: 3.4723,
  reporter_display: 'Resident',
  photos: [sampleApiPhoto],
  supporters_count: 284,
  supported_by_me: false,
  created_at: '2025-01-15T10:30:00Z',
  updated_at: '2025-01-16T08:00:00Z',
};

const sampleApiCategory = {
  name: 'Roads and potholes',
  slug: 'roads',
  description: 'Potholes, washed-out carriageways.',
  sla_hours: 48,
  is_active: true,
  lead_agency: 'LSPWC / FERMA',
};

test('mapReportFromApi transforms all backend fields correctly', () => {
  const mapped = mapReportFromApi(sampleApiReport);

  assert.equal(mapped.id, 42);
  assert.equal(mapped.reference, 'CT-2025-0001');
  assert.equal(mapped.title, 'Collapsed drainage culvert on Admiralty Way');
  assert.equal(mapped.description, 'Stagnant runoff across two lanes causing gridlock.');
  assert.equal(mapped.category, 'Drainage and flooding');
  assert.equal(mapped.categorySlug, 'drainage');
  assert.equal(mapped.status, 'In Progress');
  assert.equal(mapped.priority, 'High');
  assert.equal(mapped.state, 'Lagos State');
  assert.equal(mapped.lga, 'Eti-Osa');
  assert.equal(mapped.location, 'Admiralty Way, Lekki Phase 1');
  assert.deepEqual(mapped.coordinates, { lat: 6.4474, lng: 3.4723 });
  assert.equal(mapped.createdAt, '2025-01-15T10:30:00Z');
  assert.equal(mapped.supporters, 284);
  assert.equal(mapped.supportedByMe, false);
  assert.equal(mapped.reporterDisplay, 'Resident');
  assert.deepEqual(mapped.photos, []);
  assert.deepEqual(mapped.resolutionEvidence, []);
});

test('mapReportFromApi maps list photos and resolution evidence', () => {
  const report = {
    ...sampleApiReport,
    photos: [{ id: 12, image_url: 'https://cdn.test/report.jpg', caption: 'Issue', uploaded_at: '2025-01-15T10:30:00Z' }],
    resolution_photos: [{ id: 13, image_url: 'https://cdn.test/resolved.jpg', caption: 'Fixed', uploaded_at: '2025-01-16T10:30:00Z' }],
  };
  const mapped = mapReportFromApi(report);
  assert.equal(mapped.photos[0].url, 'https://cdn.test/report.jpg');
  assert.equal(mapped.resolutionEvidence[0].url, 'https://cdn.test/resolved.jpg');
});

test('mapReportFromApi handles null coordinates', () => {
  const report = { ...sampleApiReport, latitude: null, longitude: null };
  const mapped = mapReportFromApi(report);
  assert.equal(mapped.coordinates, null);
});

test('mapReportFromApi maps SLA hours and updated_at', () => {
  const mapped = mapReportFromApi({
    ...sampleApiReport,
    category_sla_hours: 48,
    updated_at: '2025-01-16T08:00:00Z',
  });
  assert.equal(mapped.slaHours, 48);
  assert.equal(mapped.updatedAt, '2025-01-16T08:00:00Z');
});

test('mapReportFromApi defaults missing SLA hours to null', () => {
  const mapped = mapReportFromApi(sampleApiReport);
  assert.equal(mapped.slaHours, null);
  assert.equal(mapped.updatedAt, null);
});

test('mapReportDetailFromApi maps SLA, resolution evidence, and status history', () => {
  const mapped = mapReportDetailFromApi(
    {
      ...sampleApiDetail,
      category_sla_hours: 72,
      resolution_photos: [
        {
          id: 12,
          image_url: 'http://localhost:8000/media/resolution_photos/2025/01/17/fix.jpg',
          caption: 'Pothole repaired',
          uploaded_at: '2025-01-17T09:00:00Z',
        },
      ],
      status_history: [
        {
          previous_status: 'In Progress',
          new_status: 'Resolved',
          reason: 'Pothole filled.',
          changed_at: '2025-01-17T08:30:00Z',
          actor_label: 'Authority staff',
        },
      ],
    },
    42,
  );

  assert.equal(mapped.slaHours, 72);
  assert.equal(mapped.resolutionPhotos.length, 1);
  assert.equal(mapped.resolutionPhotos[0].id, 12);
  assert.equal(mapped.resolutionPhotos[0].url, 'http://localhost:8000/media/resolution_photos/2025/01/17/fix.jpg');
  assert.equal(mapped.resolutionPhotos[0].caption, 'Pothole repaired');
  assert.equal(mapped.resolutionPhotos[0].uploadedAt, '2025-01-17T09:00:00Z');
  assert.equal(mapped.statusHistory.length, 1);
  assert.deepEqual(mapped.statusHistory[0], {
    previousStatus: 'In Progress',
    newStatus: 'Resolved',
    reason: 'Pothole filled.',
    changedAt: '2025-01-17T08:30:00Z',
    actorLabel: 'Authority staff',
  });
});

test('mapReportDetailFromApi defaults missing resolution evidence and history to arrays', () => {
  const mapped = mapReportDetailFromApi(sampleApiDetail, 42);
  assert.deepEqual(mapped.resolutionPhotos, []);
  assert.deepEqual(mapped.statusHistory, []);
});

test('mapTimelineEntryFromApi provides safe defaults', () => {
  const mapped = mapTimelineEntryFromApi({
    previous_status: 'Submitted',
    new_status: 'Under Review',
    reason: null,
    changed_at: '2025-01-16T08:00:00Z',
  });
  assert.equal(mapped.reason, '');
  assert.equal(mapped.actorLabel, 'System');
});

test('mapOrganizationFromApi maps authority profile organization details', () => {
  const mapped = mapOrganizationFromApi({
    id: 3,
    name: 'Lagos State Public Works Corporation',
    code: 'LSPWC',
    state: 'Lagos State',
    sectors: ['Roads', 'Drainage'],
    approval_status: 'approved',
    contact_email: 'desk@lspwc.gov.ng',
    contact_phone: '+2348000000000',
    headquarters: 'Ikeja',
    submitted_at: '2025-01-01T00:00:00Z',
    created_at: '2025-01-02T00:00:00Z',
    updated_at: '2025-01-03T00:00:00Z',
    authority_count: 4,
  });
  assert.equal(mapped.name, 'Lagos State Public Works Corporation');
  assert.equal(mapped.code, 'LSPWC');
  assert.equal(mapped.state, 'Lagos State');
  assert.deepEqual(mapped.sectors, ['Roads', 'Drainage']);
  assert.equal(mapped.approvalStatus, 'approved');
  assert.equal(mapped.contactEmail, 'desk@lspwc.gov.ng');
  assert.equal(mapped.contactPhone, '+2348000000000');
  assert.equal(mapped.headquarters, 'Ikeja');
  assert.equal(mapped.authorityCount, 4);
});

test('mapOrganizationFromApi handles null fields and sectors', () => {
  const mapped = mapOrganizationFromApi({
    id: 3,
    name: 'Org',
    code: 'ORG',
    state: null,
    sectors: null,
    approval_status: null,
    contact_email: null,
    contact_phone: null,
    headquarters: null,
    authority_count: 0,
  });
  assert.equal(mapped.state, '');
  assert.deepEqual(mapped.sectors, []);
  assert.equal(mapped.approvalStatus, 'pending');
  assert.equal(mapped.contactEmail, '');
  assert.equal(mapped.authorityCount, 0);
});

test('mapReportFromApi handles null latitude only', () => {
  const report = { ...sampleApiReport, latitude: null, longitude: 3.4723 };
  const mapped = mapReportFromApi(report);
  assert.equal(mapped.coordinates, null);
});

test('mapReportFromApi id is the integer primary key, not the reference', () => {
  const report = { ...sampleApiReport, id: 99, reference: 'CT-2025-9999' };
  const mapped = mapReportFromApi(report);
  assert.equal(mapped.id, 99);
  assert.equal(mapped.reference, 'CT-2025-9999');
  assert.notEqual(mapped.id, mapped.reference);
});

test('mapPhotoFromApi transforms backend photo fields correctly', () => {
  const mapped = mapPhotoFromApi(sampleApiPhoto);

  assert.equal(mapped.id, 7);
  assert.equal(mapped.url, 'http://localhost:8000/media/report_photos/2025/01/15/img.jpg');
  assert.equal(mapped.caption, 'Drainage blocked with debris');
  assert.equal(mapped.uploadedAt, '2025-01-15T11:00:00Z');
});

test('mapPhotoFromApi handles null image_url', () => {
  const photo = { ...sampleApiPhoto, image_url: null };
  const mapped = mapPhotoFromApi(photo);
  assert.equal(mapped.url, null);
});

test('mapReportDetailFromApi maps all detail fields including photos', () => {
  const mapped = mapReportDetailFromApi(sampleApiDetail, 42);

  assert.equal(mapped.id, 42);
  assert.equal(mapped.reference, 'CT-2025-0001');
  assert.equal(mapped.title, 'Collapsed drainage culvert on Admiralty Way');
  assert.equal(mapped.description, 'Stagnant runoff across two lanes causing gridlock.');
  assert.equal(mapped.category, 'Drainage and flooding');
  assert.equal(mapped.categorySlug, 'drainage');
  assert.equal(mapped.status, 'In Progress');
  assert.equal(mapped.priority, 'High');
  assert.equal(mapped.state, 'Lagos State');
  assert.equal(mapped.lga, 'Eti-Osa');
  assert.equal(mapped.location, 'Admiralty Way, Lekki Phase 1');
  assert.deepEqual(mapped.coordinates, { lat: 6.4474, lng: 3.4723 });
  assert.equal(mapped.createdAt, '2025-01-15T10:30:00Z');
  assert.equal(mapped.updatedAt, '2025-01-16T08:00:00Z');
  assert.equal(mapped.supporters, 284);
  assert.equal(mapped.supportedByMe, false);
  assert.equal(mapped.reporterDisplay, 'Resident');
  assert.equal(mapped.photos.length, 1);
  assert.equal(mapped.photos[0].id, 7);
  assert.equal(mapped.photos[0].url, 'http://localhost:8000/media/report_photos/2025/01/15/img.jpg');
  assert.equal(mapped.photos[0].caption, 'Drainage blocked with debris');
  assert.equal(mapped.photos[0].uploadedAt, '2025-01-15T11:00:00Z');
});

test('mapReportDetailFromApi uses the supplied reportId as id', () => {
  const mapped = mapReportDetailFromApi(sampleApiDetail, 123);
  assert.equal(mapped.id, 123);
});

test('mapReportDetailFromApi handles empty photos array', () => {
  const detail = { ...sampleApiDetail, photos: [] };
  const mapped = mapReportDetailFromApi(detail, 42);
  assert.deepEqual(mapped.photos, []);
});

test('mapReportDetailFromApi handles missing photos field', () => {
  const detail = { ...sampleApiDetail };
  delete detail.photos;
  const mapped = mapReportDetailFromApi(detail, 42);
  assert.deepEqual(mapped.photos, []);
});

test('mapReportDetailFromApi handles null coordinates', () => {
  const detail = { ...sampleApiDetail, latitude: null, longitude: null };
  const mapped = mapReportDetailFromApi(detail, 42);
  assert.equal(mapped.coordinates, null);
});

test('mapCategoryFromApi transforms backend category fields', () => {
  const mapped = mapCategoryFromApi(sampleApiCategory);

  assert.equal(mapped.slug, 'roads');
  assert.equal(mapped.name, 'Roads and potholes');
  assert.equal(mapped.description, 'Potholes, washed-out carriageways.');
  assert.equal(mapped.slaHours, 48);
  assert.equal(mapped.isActive, true);
  assert.equal(mapped.leadAgency, 'LSPWC / FERMA');
});

test('buildReportListParams includes search, category, status, state, page', () => {
  const params = buildReportListParams(
    {
      search: 'Lekki',
      category: 'drainage',
      status: 'In Progress',
      state: 'Lagos State',
      lga: '',
      sortBy: 'recent',
    },
    2,
  );

  assert.equal(params.get('search'), 'Lekki');
  assert.equal(params.get('category'), 'drainage');
  assert.equal(params.get('status'), 'In Progress');
  assert.equal(params.get('state'), 'Lagos State');
  assert.equal(params.get('page'), '2');
  assert.equal(params.get('ordering'), '-created_at');
  assert.equal(params.has('lga'), false);
});

test('buildReportListParams omits empty filters and page 1', () => {
  const params = buildReportListParams(
    {
      search: '',
      category: '',
      status: '',
      state: '',
      lga: '',
      sortBy: 'recent',
    },
    1,
  );

  assert.equal(params.has('search'), false);
  assert.equal(params.has('category'), false);
  assert.equal(params.has('status'), false);
  assert.equal(params.has('state'), false);
  assert.equal(params.has('lga'), false);
  assert.equal(params.has('page'), false);
  assert.equal(params.get('ordering'), '-created_at');
});

test('buildReportListParams includes lga when provided', () => {
  const params = buildReportListParams(
    { search: '', category: '', status: '', state: '', lga: 'Ikeja', sortBy: 'recent' },
    1,
  );
  assert.equal(params.get('lga'), 'Ikeja');
});

test('buildReportListParams always uses -created_at ordering regardless of sortBy', () => {
  const recentParams = buildReportListParams(
    { search: '', category: '', status: '', state: '', lga: '', sortBy: 'recent' },
    1,
  );
  assert.equal(recentParams.get('ordering'), '-created_at');

  const supportedParams = buildReportListParams(
    { search: '', category: '', status: '', state: '', lga: '', sortBy: 'supported' },
    1,
  );
  assert.equal(supportedParams.get('ordering'), '-created_at');

  const urgentParams = buildReportListParams(
    { search: '', category: '', status: '', state: '', lga: '', sortBy: 'urgent' },
    1,
  );
  assert.equal(urgentParams.get('ordering'), '-created_at');
});

test('sortReportsClientSide sorts by supporters descending', () => {
  const reports = [
    { id: '1', supporters: 10, priority: 'Normal' },
    { id: '2', supporters: 50, priority: 'Low' },
    { id: '3', supporters: 25, priority: 'High' },
  ];

  const sorted = sortReportsClientSide(reports, 'supported');
  assert.equal(sorted[0].id, '2');
  assert.equal(sorted[1].id, '3');
  assert.equal(sorted[2].id, '1');
});

test('sortReportsClientSide sorts by priority then supporters for urgent', () => {
  const reports = [
    { id: '1', priority: 'Normal', supporters: 10 },
    { id: '2', priority: 'High', supporters: 5 },
    { id: '3', priority: 'High', supporters: 20 },
    { id: '4', priority: 'Critical', supporters: 1 },
  ];

  const sorted = sortReportsClientSide(reports, 'urgent');
  assert.equal(sorted[0].id, '4');
  assert.equal(sorted[1].id, '3');
  assert.equal(sorted[2].id, '2');
  assert.equal(sorted[3].id, '1');
});

test('sortReportsClientSide returns original order for recent', () => {
  const reports = [
    { id: '1', supporters: 10, priority: 'Normal' },
    { id: '2', supporters: 50, priority: 'Low' },
  ];

  const sorted = sortReportsClientSide(reports, 'recent');
  assert.equal(sorted[0].id, '1');
  assert.equal(sorted[1].id, '2');
});

test('sortReportsClientSide does not mutate the original array', () => {
  const reports = [
    { id: '1', supporters: 10, priority: 'Normal' },
    { id: '2', supporters: 50, priority: 'Low' },
  ];
  const originalOrder = reports.map((r) => r.id);

  sortReportsClientSide(reports, 'supported');
  assert.deepEqual(reports.map((r) => r.id), originalOrder);
});

// --- Stage 4F.4.3.2: Report creation payload and photo FormData tests ---

test('buildReportCreatePayload maps form fields to backend contract', () => {
  const payload = buildReportCreatePayload({
    title: 'Pothole on Main Street',
    category: 'roads',
    description: 'A deep pothole near the junction.',
    state: 'Lagos State',
    lga: 'Ikeja',
    location: 'Main Street near junction',
    latitude: 6.5954,
    longitude: 3.3532,
  });

  assert.equal(payload.title, 'Pothole on Main Street');
  assert.equal(payload.description, 'A deep pothole near the junction.');
  assert.equal(payload.category, 'roads');
  assert.equal(payload.state, 'Lagos State');
  assert.equal(payload.lga, 'Ikeja');
  assert.equal(payload.location, 'Main Street near junction');
  assert.equal(payload.latitude, 6.5954);
  assert.equal(payload.longitude, 3.3532);
});

test('buildReportCreatePayload trims title, description, and location', () => {
  const payload = buildReportCreatePayload({
    title: '  Pothole  ',
    category: 'roads',
    description: '  Deep pothole.  ',
    state: 'Lagos State',
    lga: 'Ikeja',
    location: '  Main Street  ',
    latitude: 6.5954,
    longitude: 3.3532,
  });

  assert.equal(payload.title, 'Pothole');
  assert.equal(payload.description, 'Deep pothole.');
  assert.equal(payload.location, 'Main Street');
});

test('buildReportCreatePayload sends category slug, not display label', () => {
  const payload = buildReportCreatePayload({
    title: 'Test',
    category: 'drainage',
    description: 'Test description.',
    state: 'Lagos State',
    lga: 'Ikeja',
    location: 'Test location',
    latitude: 6.5954,
    longitude: 3.3532,
  });

  assert.equal(payload.category, 'drainage');
  assert.notEqual(payload.category, 'Drainage and flooding');
});

test('buildReportCreatePayload does not include photos or priority', () => {
  const payload = buildReportCreatePayload({
    title: 'Test',
    category: 'roads',
    description: 'Test description.',
    state: 'Lagos State',
    lga: 'Ikeja',
    location: 'Test location',
    latitude: 6.5954,
    longitude: 3.3532,
    photos: [{ id: '1', file: {} }],
    priority: 'Critical',
  });

  assert.equal(payload.photos, undefined);
  assert.equal(payload.priority, undefined);
  assert.equal(payload.status, undefined);
  assert.equal(payload.reference, undefined);
});

test('buildPhotoFormData appends image File and caption', () => {
  const fakeBlob = new Blob(['fake image data'], { type: 'image/jpeg' });
  const formData = buildPhotoFormData({ file: fakeBlob, caption: 'Drainage blocked' });

  assert.ok(formData.has('image'));
  assert.ok(formData.get('image') instanceof Blob);
  assert.equal(formData.get('caption'), 'Drainage blocked');
});

test('buildPhotoFormData omits caption when empty', () => {
  const fakeBlob = new Blob(['fake image data'], { type: 'image/jpeg' });
  const formData = buildPhotoFormData({ file: fakeBlob, caption: '' });

  assert.ok(formData.has('image'));
  assert.ok(formData.get('image') instanceof Blob);
  assert.equal(formData.get('caption'), null);
});

test('buildPhotoFormData omits caption when whitespace-only', () => {
  const fakeBlob = new Blob(['fake image data'], { type: 'image/jpeg' });
  const formData = buildPhotoFormData({ file: fakeBlob, caption: '   ' });

  assert.ok(formData.has('image'));
  assert.ok(formData.get('image') instanceof Blob);
  assert.equal(formData.get('caption'), null);
});

test('buildPhotoFormData trims caption before appending', () => {
  const fakeBlob = new Blob(['fake image data'], { type: 'image/jpeg' });
  const formData = buildPhotoFormData({ file: fakeBlob, caption: '  Caption text  ' });

  assert.equal(formData.get('caption'), 'Caption text');
});

const sampleApiActivity = {
  report_id: 42,
  report_reference: 'CT-2026-0001',
  report_title: 'Collapsed drainage culvert',
  previous_status: 'Submitted',
  new_status: 'Under Review',
  reason: 'Starting review.',
  changed_at: '2026-01-15T10:30:00Z',
  actor_label: 'Authority staff',
};

test('mapReportActivityFromApi maps all backend fields', () => {
  const mapped = mapReportActivityFromApi(sampleApiActivity);
  assert.equal(mapped.reportId, 42);
  assert.equal(mapped.reference, 'CT-2026-0001');
  assert.equal(mapped.title, 'Collapsed drainage culvert');
  assert.equal(mapped.previousStatus, 'Submitted');
  assert.equal(mapped.newStatus, 'Under Review');
  assert.equal(mapped.reason, 'Starting review.');
  assert.equal(mapped.changedAt, '2026-01-15T10:30:00Z');
  assert.equal(mapped.actorLabel, 'Authority staff');
});

test('mapReportActivityFromApi uses integer report_id for navigation', () => {
  const mapped = mapReportActivityFromApi(sampleApiActivity);
  assert.equal(mapped.reportId, 42);
  assert.equal(typeof mapped.reportId, 'number');
  assert.notEqual(mapped.reportId, mapped.reference);
});

test('mapReportActivityFromApi defaults missing reason to empty string', () => {
  const mapped = mapReportActivityFromApi({ ...sampleApiActivity, reason: undefined });
  assert.equal(mapped.reason, '');
});

test('normalizePagedResponse reads count, page, page_size, total_pages', () => {
  const normalized = normalizePagedResponse({
    count: 45,
    page: 2,
    page_size: 20,
    total_pages: 3,
    results: [{ report_id: 1 }],
  });
  assert.equal(normalized.count, 45);
  assert.equal(normalized.page, 2);
  assert.equal(normalized.page_size, 20);
  assert.equal(normalized.total_pages, 3);
  assert.equal(normalized.results.length, 1);
});

test('normalizePagedResponse computes hasNext and hasPrev', () => {
  assert.deepEqual(
    (({ hasNext, hasPrev }) => ({ hasNext, hasPrev }))(
      normalizePagedResponse({ page: 1, total_pages: 3, results: [] })
    ),
    { hasNext: true, hasPrev: false }
  );
  const last = normalizePagedResponse({ page: 3, total_pages: 3, results: [] });
  assert.equal(last.hasNext, false);
  assert.equal(last.hasPrev, true);
});

test('normalizePagedResponse falls back safely for missing fields', () => {
  const normalized = normalizePagedResponse(undefined, 2);
  assert.deepEqual(normalized.results, []);
  assert.equal(normalized.count, 0);
  assert.equal(normalized.page, 2);
  assert.equal(normalized.total_pages, 0);
  assert.equal(normalized.page_size, 20);
  assert.equal(normalized.hasNext, false);
  assert.equal(normalized.hasPrev, true);
});

test('formatActivityTimestamp returns a readable string for valid input', () => {
  const formatted = formatActivityTimestamp('2026-01-15T10:30:00Z');
  assert.equal(typeof formatted, 'string');
  assert.ok(formatted.length > 0);
  assert.ok(!formatted.includes('Invalid Date'));
});

test('formatActivityTimestamp returns empty string for missing or invalid input', () => {
  assert.equal(formatActivityTimestamp(undefined), '');
  assert.equal(formatActivityTimestamp(null), '');
  assert.equal(formatActivityTimestamp(''), '');
  assert.equal(formatActivityTimestamp('not-a-date'), '');
});

// --- Stage 4F.7.8: Comment mapping tests ---

const sampleApiComment = {
  id: 7,
  author_display: 'Resident',
  body: 'This needs urgent attention.',
  created_at: '2026-01-15T10:30:00Z',
};

test('mapCommentFromApi maps all backend fields', () => {
  const mapped = mapCommentFromApi(sampleApiComment);
  assert.equal(mapped.id, 7);
  assert.equal(mapped.author, 'Resident');
  assert.equal(mapped.body, 'This needs urgent attention.');
  assert.equal(mapped.createdAt, '2026-01-15T10:30:00Z');
});

test('mapCommentFromApi defaults author to Resident when missing', () => {
  const mapped = mapCommentFromApi({ ...sampleApiComment, author_display: undefined });
  assert.equal(mapped.author, 'Resident');
});

// --- Stage 4F.8.1: Flag mapping tests ---

const sampleApiFlag = {
  id: 11,
  report_id: 42,
  reference: 'CT-2026-0001',
  report_title: 'Pothole on Main Street',
  report_is_hidden: false,
  reason: 'spam',
  status: 'pending',
  resolution_note: '',
  resolved_at: null,
  resolved_by_label: null,
  created_at: '2026-01-15T10:30:00Z',
};

test('mapReportFlagFromApi maps all backend fields', () => {
  const mapped = mapReportFlagFromApi(sampleApiFlag);
  assert.equal(mapped.id, 11);
  assert.equal(mapped.reportId, 42);
  assert.equal(mapped.reference, 'CT-2026-0001');
  assert.equal(mapped.reportTitle, 'Pothole on Main Street');
  assert.equal(mapped.reportIsHidden, false);
  assert.equal(mapped.reason, 'spam');
  assert.equal(mapped.status, 'pending');
  assert.equal(mapped.resolutionNote, '');
  assert.equal(mapped.resolvedAt, null);
  assert.equal(mapped.resolvedByLabel, null);
  assert.equal(mapped.createdAt, '2026-01-15T10:30:00Z');
});

test('mapReportFlagFromApi maps resolved moderation metadata', () => {
  const mapped = mapReportFlagFromApi({
    ...sampleApiFlag,
    status: 'resolved',
    report_is_hidden: true,
    resolution_note: 'Confirmed spam.',
    resolved_at: '2026-01-16T09:00:00Z',
    resolved_by_label: 'Platform administrator',
  });
  assert.equal(mapped.status, 'resolved');
  assert.equal(mapped.reportIsHidden, true);
  assert.equal(mapped.resolutionNote, 'Confirmed spam.');
  assert.equal(mapped.resolvedAt, '2026-01-16T09:00:00Z');
  assert.equal(mapped.resolvedByLabel, 'Platform administrator');
});

test('mapReportFlagFromApi exposes no flagger or reporter identity', () => {
  const mapped = mapReportFlagFromApi(sampleApiFlag);
  assert.equal(
    Object.keys(mapped).sort().join(','),
    'createdAt,id,reason,reference,reportId,reportIsHidden,reportTitle,resolutionNote,resolvedAt,resolvedByLabel,status'
  );
});

const sampleApiModerationEvent = {
  id: 5,
  report_id: 42,
  report_reference: 'CT-2026-0001',
  report_title: 'Pothole on Main Street',
  flag_id: 11,
  action: 'flag_resolved',
  note: 'Confirmed spam.',
  actor_label: 'Platform administrator',
  created_at: '2026-01-16T09:00:00Z',
};

test('mapModerationEventFromApi maps all backend fields', () => {
  const mapped = mapModerationEventFromApi(sampleApiModerationEvent);
  assert.equal(mapped.id, 5);
  assert.equal(mapped.reportId, 42);
  assert.equal(mapped.reference, 'CT-2026-0001');
  assert.equal(mapped.reportTitle, 'Pothole on Main Street');
  assert.equal(mapped.flagId, 11);
  assert.equal(mapped.action, 'flag_resolved');
  assert.equal(mapped.note, 'Confirmed spam.');
  assert.equal(mapped.actorLabel, 'Platform administrator');
  assert.equal(mapped.createdAt, '2026-01-16T09:00:00Z');
});

test('mapModerationEventFromApi handles null flag_id and note', () => {
  const mapped = mapModerationEventFromApi({
    ...sampleApiModerationEvent,
    flag_id: null,
    note: undefined,
  });
  assert.equal(mapped.flagId, null);
  assert.equal(mapped.note, '');
});

test('mapCategoryFromApi includes id and active state', () => {
  const mapped = mapCategoryFromApi({
    ...sampleApiCategory,
    id: 9,
    is_active: false,
  });
  assert.equal(mapped.id, 9);
  assert.equal(mapped.isActive, false);
});

test('mapReportFromApi maps assignment and visibility fields', () => {
  const mapped = mapReportFromApi({
    ...sampleApiReport,
    assigned_agency_id: 3,
    assigned_agency_name: 'Org A',
    is_hidden: true,
  });
  assert.equal(mapped.assignedAgencyId, 3);
  assert.equal(mapped.assignedAgencyName, 'Org A');
  assert.equal(mapped.isHidden, true);
});

test('mapReportDetailFromApi defaults assignment and visibility fields', () => {
  const mapped = mapReportDetailFromApi(sampleApiDetail, 42);
  assert.equal(mapped.assignedAgencyId, null);
  assert.equal(mapped.assignedAgencyName, null);
  assert.equal(mapped.isHidden, false);
});

test('mapReportMarkerFromApi maps marker fields and coordinates', () => {
  const mapped = mapReportMarkerFromApi({
    id: 9,
    reference: 'CT-2026-0009',
    title: 'Broken streetlight',
    category_name: 'Streetlights and electricity infrastructure',
    category_slug: 'electricity',
    status: 'Submitted',
    priority: 'Normal',
    state: 'Lagos State',
    lga: 'Ikeja',
    location: 'Allen Avenue',
    latitude: '6.600000',
    longitude: '3.350000',
    supporters_count: 4,
    created_at: '2026-01-16T09:00:00Z',
  });
  assert.deepEqual(mapped, {
    id: 9,
    reference: 'CT-2026-0009',
    title: 'Broken streetlight',
    category: 'Streetlights and electricity infrastructure',
    categorySlug: 'electricity',
    status: 'Submitted',
    priority: 'Normal',
    state: 'Lagos State',
    lga: 'Ikeja',
    location: 'Allen Avenue',
    coordinates: { lat: 6.6, lng: 3.35 },
    supporters: 4,
    createdAt: '2026-01-16T09:00:00Z',
  });
  assert.equal('reporter' in mapped, false);
  assert.equal('reporterDisplay' in mapped, false);
});

test('mapReportMarkerFromApi preserves null coordinates', () => {
  const mapped = mapReportMarkerFromApi({
    id: 10,
    latitude: null,
    longitude: null,
    supporters_count: 0,
  });
  assert.equal(mapped.coordinates, null);
  assert.equal(mapped.supporters, 0);
});