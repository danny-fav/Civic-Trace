import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { authorityReportsApi, adminReportsApi, adminUsersApi, organizationsApi, onboardingApi, reportsApi, authApi, categoriesApi, adminStatsApi, notificationsApi, analyticsApi } from './civicService.js';

// civicService resolves API_BASE_URL as
//   import.meta.env?.VITE_API_BASE_URL || '/api/v1'
// Under Node, import.meta.env is undefined, so the default '/api/v1' is used.

let originalFetch;
let calls;

function jsonResponse(body) {
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  };
}

beforeEach(() => {
  originalFetch = global.fetch;
  calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return jsonResponse({ ok: true });
  };
});

afterEach(() => {
  global.fetch = originalFetch;
});

test('authorityReportsApi.list page 1 requests /authority/reports/ with no page param', async () => {
  await authorityReportsApi.list(1, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/authority/reports/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('authorityReportsApi.list default page requests /authority/reports/ with no page param', async () => {
  await authorityReportsApi.list(undefined, 'tok');

  assert.equal(calls[0].url, '/api/v1/authority/reports/');
});

test('authorityReportsApi.list page 2 does not throw and requests ?page=2', async () => {
  // If the undefined buildQueryString reference were still present, this
  // call would throw a ReferenceError before reaching fetch.
  await authorityReportsApi.list(2, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/authority/reports/?page=2');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('authorityReportsApi.list page 3 requests ?page=3', async () => {
  await authorityReportsApi.list(3, 'tok');

  assert.equal(calls[0].url, '/api/v1/authority/reports/?page=3');
});

test('authorityReportsApi.list preserves request options and headers', async () => {
  await authorityReportsApi.list(1, 'tok');

  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.credentials, 'include');
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('authorityReportsApi.list omits Authorization header when no token', async () => {
  await authorityReportsApi.list(1);

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('authorityReportsApi.list returns the parsed response body', async () => {
  global.fetch = async () => jsonResponse({ count: 5, results: [] });

  const data = await authorityReportsApi.list(2, 'tok');

  assert.deepEqual(data, { count: 5, results: [] });
});

test('reportsApi.mine requests /reports/mine/ with bearer token', async () => {
  await reportsApi.mine({}, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/reports/mine/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.equal(calls[0].options.credentials, 'include');
});

test('reportsApi.mine passes page param as ?page=2', async () => {
  await reportsApi.mine({ page: 2 }, 'tok');

  assert.equal(calls[0].url, '/api/v1/reports/mine/?page=2');
});

test('reportsApi.mine omits Authorization header when no token', async () => {
  await reportsApi.mine({});

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('reportsApi.mine returns the parsed paginated response body', async () => {
  global.fetch = async () =>
    jsonResponse({ count: 3, page: 1, total_pages: 1, results: [] });

  const data = await reportsApi.mine({}, 'tok');

  assert.deepEqual(data, {
    count: 3,
    page: 1,
    total_pages: 1,
    results: [],
  });
});

test('authApi.meUpdate PATCHs /auth/me/ with bearer token and body', async () => {
  await authApi.meUpdate({ name: 'Amina Bello' }, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/auth/me/');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.equal(
    calls[0].options.headers['Content-Type'],
    'application/json'
  );
  assert.equal(calls[0].options.body, JSON.stringify({ name: 'Amina Bello' }));
});

test('authApi.meUpdate omits Authorization header when no token', async () => {
  await authApi.meUpdate({ name: 'Amina Bello' });

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('authApi.meUpdate returns the parsed updated profile', async () => {
  global.fetch = async () =>
    jsonResponse({
      email: 'resident@example.com',
      role: 'resident',
      name: 'Amina Bello',
      state: 'Lagos State',
      lga: 'Lagos Mainland',
    });

  const data = await authApi.meUpdate(
    { name: 'Amina Bello', state: 'Lagos State', lga: 'Lagos Mainland' },
    'tok'
  );

  assert.deepEqual(data, {
    email: 'resident@example.com',
    role: 'resident',
    name: 'Amina Bello',
    state: 'Lagos State',
    lga: 'Lagos Mainland',
  });
});

test('reportsApi.toggleSupport POSTs /reports/<id>/support/ with bearer token', async () => {
  await reportsApi.toggleSupport(42, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/reports/42/support/');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.equal(calls[0].options.credentials, 'include');
});

test('reportsApi.toggleSupport omits Authorization header when no token', async () => {
  await reportsApi.toggleSupport(42);

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('reportsApi.toggleSupport returns the parsed toggle result', async () => {
  global.fetch = async () =>
    jsonResponse({ supported: true, supporters_count: 5 });

  const data = await reportsApi.toggleSupport(42, 'tok');

  assert.deepEqual(data, { supported: true, supporters_count: 5 });
});

test('reportsApi.comments GETs /reports/<id>/comments/ without auth', async () => {
  await reportsApi.comments(42);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/reports/42/comments/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('reportsApi.comments returns the parsed comments array', async () => {
  global.fetch = async () =>
    jsonResponse([
      { id: 1, author_display: 'Resident', body: 'Great report!', created_at: '2026-01-01T10:00:00Z' },
      { id: 2, author_display: 'Resident', body: 'Needs follow-up.', created_at: '2026-01-02T10:00:00Z' },
    ]);

  const data = await reportsApi.comments(42);

  assert.deepEqual(data, [
    { id: 1, author_display: 'Resident', body: 'Great report!', created_at: '2026-01-01T10:00:00Z' },
    { id: 2, author_display: 'Resident', body: 'Needs follow-up.', created_at: '2026-01-02T10:00:00Z' },
  ]);
});

test('reportsApi.addComment POSTs /reports/<id>/comments/ with bearer token and body', async () => {
  await reportsApi.addComment(42, { body: 'This is a comment.' }, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/reports/42/comments/');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.equal(calls[0].options.body, JSON.stringify({ body: 'This is a comment.' }));
});

test('reportsApi.addComment omits Authorization header when no token', async () => {
  await reportsApi.addComment(42, { body: 'Hi' });

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('reportsApi.addComment returns the parsed created comment', async () => {
  global.fetch = async () =>
    jsonResponse({
      id: 7,
      author_display: 'Resident',
      body: 'This is a comment.',
      created_at: '2026-01-01T10:00:00Z',
    });

  const data = await reportsApi.addComment(42, { body: 'This is a comment.' }, 'tok');

  assert.deepEqual(data, {
    id: 7,
    author_display: 'Resident',
    body: 'This is a comment.',
    created_at: '2026-01-01T10:00:00Z',
  });
});

// --- Stage 4F.7.11: Report editing tests ---

test('reportsApi.update PATCHs /reports/<id>/ with bearer token and editable fields', async () => {
  await reportsApi.update(42, { title: 'Updated title', state: 'Lagos State' }, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/reports/42/');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
  assert.equal(
    calls[0].options.body,
    JSON.stringify({ title: 'Updated title', state: 'Lagos State' })
  );
});

test('reportsApi.update omits Authorization header when no token', async () => {
  await reportsApi.update(42, { title: 'Updated title' });

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('reportsApi.update returns the parsed updated report', async () => {
  global.fetch = async () =>
    jsonResponse({
      id: 42,
      reference: 'CT-2026-0001',
      title: 'Updated title',
      description: 'Updated description.',
      status: 'Submitted',
    });

  const data = await reportsApi.update(
    42,
    { title: 'Updated title', description: 'Updated description.' },
    'tok'
  );

  assert.deepEqual(data, {
    id: 42,
    reference: 'CT-2026-0001',
    title: 'Updated title',
    description: 'Updated description.',
    status: 'Submitted',
  });
});

// --- Stage 4F.8.1: Admin report API tests ---

test('adminReportsApi.list GETs /reports/ with bearer token and query params', async () => {
  await adminReportsApi.list({ search: 'pothole', status: 'Submitted', page: 2 }, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/reports/?search=pothole&status=Submitted&page=2');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('adminReportsApi.list omits Authorization header when no token', async () => {
  await adminReportsApi.list({});

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('adminReportsApi.list returns the parsed paginated reports response', async () => {
  global.fetch = async () =>
    jsonResponse({
      count: 5,
      page: 1,
      page_size: 20,
      total_pages: 1,
      results: [
        {
          id: 1,
          reference: 'CT-2026-0001',
          title: 'Pothole on Main Street',
          description: 'Large pothole.',
          category_name: 'Roads',
          category_slug: 'roads',
          status: 'Submitted',
          priority: 'High',
          state: 'Lagos State',
          lga: 'Ikeja',
          location: 'Main Street',
          latitude: 6.5244,
          longitude: 3.3792,
          reporter_display: 'Resident',
          supporters_count: 3,
          supported_by_me: false,
          created_at: '2026-01-15T10:00:00Z',
        },
      ],
    });

  const data = await adminReportsApi.list({}, 'tok');

  assert.equal(data.count, 5);
  assert.equal(data.results.length, 1);
  assert.equal(data.results[0].id, 1);
  assert.equal(data.results[0].reference, 'CT-2026-0001');
});

test('adminReportsApi.flags GETs /admin/reports/flags/ with bearer token', async () => {
  await adminReportsApi.flags('tok', 1);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/admin/reports/flags/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('adminReportsApi.flags passes page as ?page=2', async () => {
  await adminReportsApi.flags('tok', 2);

  assert.equal(calls[0].url, '/api/v1/admin/reports/flags/?page=2');
});

test('adminReportsApi.flags omits Authorization header when no token', async () => {
  await adminReportsApi.flags(null, 1);

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('adminReportsApi.flags returns the parsed paginated flags response', async () => {
  global.fetch = async () =>
    jsonResponse({
      count: 2,
      page: 1,
      page_size: 20,
      total_pages: 1,
      results: [
        {
          id: 11,
          reference: 'CT-2026-0001',
          reason: 'spam',
          created_at: '2026-01-15T10:30:00Z',
        },
        {
          id: 12,
          reference: 'CT-2026-0002',
          reason: 'abusive',
          created_at: '2026-01-16T10:30:00Z',
        },
      ],
    });

  const data = await adminReportsApi.flags('tok', 1);

  assert.equal(data.count, 2);
  assert.equal(data.results.length, 2);
  assert.equal(data.results[0].id, 11);
  assert.equal(data.results[0].reference, 'CT-2026-0001');
  assert.equal(data.results[0].reason, 'spam');
  // No flagger or reporter PII in the response.
  assert.equal(JSON.stringify(data).toLowerCase().includes('email'), false);
  assert.equal(JSON.stringify(data).toLowerCase().includes('flagger'), false);
});

test('adminReportsApi.updateStatus PATCHs /admin/reports/<id>/status/ with bearer token', async () => {
  await adminReportsApi.updateStatus(42, { new_status: 'Under Review', reason: 'Reviewing.' }, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/admin/reports/42/status/');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.equal(
    calls[0].options.body,
    JSON.stringify({ new_status: 'Under Review', reason: 'Reviewing.' })
  );
});

test('adminReportsApi.updateStatus omits reason when not required', async () => {
  await adminReportsApi.updateStatus(42, { new_status: 'Accepted' }, 'tok');

  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.new_status, 'Accepted');
  assert.equal(body.reason, undefined);
});

test('adminReportsApi.updateStatus omits Authorization header when no token', async () => {
  await adminReportsApi.updateStatus(42, { new_status: 'Accepted' });

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('adminReportsApi.updateStatus returns the parsed updated report', async () => {
  global.fetch = async () =>
    jsonResponse({
      id: 42,
      reference: 'CT-2026-0001',
      title: 'Test report',
      status: 'Under Review',
    });

  const data = await adminReportsApi.updateStatus(
    42,
    { new_status: 'Under Review', reason: 'Reviewing.' },
    'tok'
  );

  assert.deepEqual(data, {
    id: 42,
    reference: 'CT-2026-0001',
    title: 'Test report',
    status: 'Under Review',
  });
});

// --- Stage 4F.8.2: Categories API tests ---

test('categoriesApi.list GETs /categories/ with bearer token', async () => {
  await categoriesApi.list('tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/categories/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('categoriesApi.list omits Authorization header when no token', async () => {
  await categoriesApi.list();

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('categoriesApi.list returns the parsed categories array', async () => {
  global.fetch = async () =>
    jsonResponse([
      {
        name: 'Roads and potholes',
        slug: 'roads',
        description: 'Potholes and washed-out carriageways.',
        sla_hours: 48,
        is_active: true,
        lead_agency: 'LSPWC',
      },
    ]);

  const data = await categoriesApi.list('tok');

  assert.deepEqual(data, [
    {
      name: 'Roads and potholes',
      slug: 'roads',
      description: 'Potholes and washed-out carriageways.',
      sla_hours: 48,
      is_active: true,
      lead_agency: 'LSPWC',
    },
  ]);
});

test('categoriesApi.create POSTs /categories/ with bearer token and body', async () => {
  await categoriesApi.create(
    {
      name: 'Waste management',
      slug: 'waste',
      description: 'Refuse collection and illegal dumping.',
      sla_hours: 24,
      is_active: true,
      lead_agency: 'LAWMA',
    },
    'tok'
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/categories/');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.equal(
    calls[0].options.body,
    JSON.stringify({
      name: 'Waste management',
      slug: 'waste',
      description: 'Refuse collection and illegal dumping.',
      sla_hours: 24,
      is_active: true,
      lead_agency: 'LAWMA',
    })
  );
});

test('categoriesApi.create omits Authorization header when no token', async () => {
  await categoriesApi.create({ name: 'Test', slug: 'test' });

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('categoriesApi.create returns the parsed created category', async () => {
  global.fetch = async () =>
    jsonResponse({
      name: 'Waste management',
      slug: 'waste',
      description: 'Refuse collection.',
      sla_hours: 24,
      is_active: true,
      lead_agency: 'LAWMA',
    });

  const data = await categoriesApi.create(
    { name: 'Waste management', slug: 'waste', description: 'Refuse collection.', sla_hours: 24, is_active: true, lead_agency: 'LAWMA' },
    'tok'
  );

  assert.deepEqual(data, {
    name: 'Waste management',
    slug: 'waste',
    description: 'Refuse collection.',
    sla_hours: 24,
    is_active: true,
    lead_agency: 'LAWMA',
  });
});

test('categoriesApi.create handles 400 validation errors', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 400,
    text: async () => JSON.stringify({ name: ['Category with this name already exists.'] }),
  });

  let error;
  try {
    await categoriesApi.create({ name: 'Duplicate', slug: 'dup' }, 'tok');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 400);
  assert.ok(error.data);
});

test('categoriesApi.create handles 403 forbidden', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 403,
    text: async () => JSON.stringify({ detail: 'Platform administrator role required.' }),
  });

  let error;
  try {
    await categoriesApi.create({ name: 'Test', slug: 'test' }, 'resident-token');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 403);
});

test('categoriesApi.create handles 401 unauthorized', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 401,
    text: async () => JSON.stringify({ detail: 'Authentication credentials were not provided.' }),
  });

  let error;
  try {
    await categoriesApi.create({ name: 'Test', slug: 'test' }, 'bad-token');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 401);
});

// --- Stage 4F.8.3a: Admin Users API tests ---

test('adminUsersApi.list GETs /admin/users/ with bearer token and no params', async () => {
  await adminUsersApi.list({}, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/admin/users/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('adminUsersApi.list includes search param', async () => {
  await adminUsersApi.list({ search: 'John' }, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/users/?search=John');
});

test('adminUsersApi.list includes role filter', async () => {
  await adminUsersApi.list({ role: 'authority' }, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/users/?role=authority');
});

test('adminUsersApi.list includes is_active filter', async () => {
  await adminUsersApi.list({ is_active: 'true' }, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/users/?is_active=true');
});

test('adminUsersApi.list includes page param', async () => {
  await adminUsersApi.list({ page: 2 }, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/users/?page=2');
});

test('adminUsersApi.list includes ordering param', async () => {
  await adminUsersApi.list({ ordering: 'email' }, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/users/?ordering=email');
});

test('adminUsersApi.list combines multiple params', async () => {
  await adminUsersApi.list({ search: 'test', role: 'resident', is_active: 'false', page: 1 }, 'tok');

  const url = calls[0].url;
  assert.ok(url.includes('search=test'));
  assert.ok(url.includes('role=resident'));
  assert.ok(url.includes('is_active=false'));
  assert.ok(url.includes('page=1'));
});

test('adminUsersApi.list omits Authorization header when no token', async () => {
  await adminUsersApi.list();

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('adminUsersApi.list returns parsed paginated response', async () => {
  global.fetch = async () =>
    jsonResponse({
      count: 3,
      page: 1,
      page_size: 20,
      total_pages: 1,
      results: [
        { id: 1, name: 'Alice', email: 'alice@example.com', role: 'resident', is_active: true },
        { id: 2, name: 'Bob', email: 'bob@example.com', role: 'authority', is_active: true },
      ],
    });

  const data = await adminUsersApi.list({}, 'tok');

  assert.equal(data.count, 3);
  assert.equal(data.page, 1);
  assert.equal(data.page_size, 20);
  assert.equal(data.total_pages, 1);
  assert.equal(data.results.length, 2);
  assert.equal(data.results[0].id, 1);
  assert.equal(data.results[0].email, 'alice@example.com');
});

test('adminUsersApi.list handles 401 unauthorized', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 401,
    text: async () => JSON.stringify({ detail: 'Authentication credentials were not provided.' }),
  });

  let error;
  try {
    await adminUsersApi.list({}, 'bad-token');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 401);
});

test('adminUsersApi.list handles 403 forbidden', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 403,
    text: async () => JSON.stringify({ detail: 'Platform administrator role required.' }),
  });

  let error;
  try {
    await adminUsersApi.list({}, 'resident-token');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 403);
});

test('adminUsersApi.list handles network errors', async () => {
  global.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };

  let error;
  try {
    await adminUsersApi.list({}, 'tok');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
});


// --- Stage 4F.8.3e: Admin Users status update API tests ---

test('adminUsersApi.updateStatus PATCHs /admin/users/<id>/status/ with bearer token', async () => {
  await adminUsersApi.updateStatus(42, false, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/admin/users/42/status/');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
  assert.equal(calls[0].options.credentials, 'include');
});

test('adminUsersApi.updateStatus sends is_active false for suspend', async () => {
  await adminUsersApi.updateStatus(42, false, 'tok');

  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.is_active, false);
});

test('adminUsersApi.updateStatus sends is_active true for activate', async () => {
  await adminUsersApi.updateStatus(42, true, 'tok');

  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.is_active, true);
});

test('adminUsersApi.updateStatus omits Authorization header when no token', async () => {
  await adminUsersApi.updateStatus(42, false);

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('adminUsersApi.updateStatus returns parsed response', async () => {
  global.fetch = async () =>
    jsonResponse({
      id: 42,
      name: 'Alice',
      email: 'alice@example.com',
      role: 'resident',
      is_active: false,
    });

  const data = await adminUsersApi.updateStatus(42, false, 'tok');

  assert.equal(data.id, 42);
  assert.equal(data.is_active, false);
  assert.equal(data.name, 'Alice');
});

test('adminUsersApi.updateStatus handles 400', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 400,
    text: async () =>
      JSON.stringify({ detail: 'You cannot deactivate your own account.' }),
  });

  let error;
  try {
    await adminUsersApi.updateStatus(1, false, 'tok');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 400);
  assert.equal(error.data.detail, 'You cannot deactivate your own account.');
});

test('adminUsersApi.updateStatus handles 401', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 401,
    text: async () => JSON.stringify({ detail: 'Authentication failed.' }),
  });

  let error;
  try {
    await adminUsersApi.updateStatus(1, false, 'bad-token');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 401);
});

test('adminUsersApi.updateStatus handles 403', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 403,
    text: async () => JSON.stringify({ detail: 'Platform administrator role required.' }),
  });

  let error;
  try {
    await adminUsersApi.updateStatus(1, false, 'resident-token');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 403);
});

test('adminUsersApi.updateStatus handles 404', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 404,
    text: async () => JSON.stringify({ detail: 'User not found.' }),
  });

  let error;
  try {
    await adminUsersApi.updateStatus(999, false, 'tok');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 404);
});

test('adminUsersApi.updateStatus handles 409 last admin', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 409,
    text: async () =>
      JSON.stringify({
        detail: 'Cannot deactivate the last active platform administrator.',
      }),
  });

  let error;
  try {
    await adminUsersApi.updateStatus(1, false, 'tok');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 409);
});

test('adminUsersApi.updateStatus handles network errors', async () => {
  global.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };

  let error;
  try {
    await adminUsersApi.updateStatus(1, false, 'tok');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
});

// --- Stage 4F.8.3h/i: Admin Users role, detail, profile, audit-history API tests ---

test('adminUsersApi.updateRole PATCHs /admin/users/<id>/role/ with bearer token', async () => {
  await adminUsersApi.updateRole(42, 'authority', 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/admin/users/42/role/');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
  assert.equal(calls[0].options.credentials, 'include');
});

test('adminUsersApi.updateRole sends role in body', async () => {
  await adminUsersApi.updateRole(42, 'admin', 'tok');

  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.role, 'admin');
});

test('adminUsersApi.updateRole returns parsed response', async () => {
  global.fetch = async () =>
    jsonResponse({
      id: 42,
      name: 'Alice',
      email: 'alice@example.com',
      role: 'admin',
      is_active: true,
    });

  const data = await adminUsersApi.updateRole(42, 'admin', 'tok');

  assert.equal(data.id, 42);
  assert.equal(data.role, 'admin');
});

test('adminUsersApi.updateRole handles 409 last admin', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 409,
    text: async () =>
      JSON.stringify({
        detail: 'Cannot change the role of the last active platform administrator.',
      }),
  });

  let error;
  try {
    await adminUsersApi.updateRole(1, 'resident', 'tok');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 409);
});

test('adminUsersApi.getUserDetail GETs /admin/users/<id>/ with bearer token', async () => {
  await adminUsersApi.getUserDetail(42, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[calls.length - 1].url, '/api/v1/admin/users/42/');
  assert.equal(calls[calls.length - 1].options.method, 'GET');
  assert.equal(calls[calls.length - 1].options.headers.Authorization, 'Bearer tok');
});

test('adminUsersApi.getUserDetail returns parsed response', async () => {
  global.fetch = async () =>
    jsonResponse({
      id: 42,
      name: 'Alice',
      email: 'alice@example.com',
      role: 'resident',
      is_active: true,
      state: 'Lagos',
      lga: 'Ikeja',
    });

  const data = await adminUsersApi.getUserDetail(42, 'tok');

  assert.equal(data.id, 42);
  assert.equal(data.name, 'Alice');
  assert.equal(data.state, 'Lagos');
});

test('adminUsersApi.updateUserProfile PATCHs /admin/users/<id>/profile/ with bearer token', async () => {
  await adminUsersApi.updateUserProfile(42, { name: 'New Name' }, 'tok');

  assert.equal(calls[calls.length - 1].url, '/api/v1/admin/users/42/profile/');
  assert.equal(calls[calls.length - 1].options.method, 'PATCH');
  assert.equal(calls[calls.length - 1].options.headers.Authorization, 'Bearer tok');

  const body = JSON.parse(calls[calls.length - 1].options.body);
  assert.equal(body.name, 'New Name');
});

test('adminUsersApi.updateUserProfile sends only provided fields', async () => {
  await adminUsersApi.updateUserProfile(42, { state: 'Lagos' }, 'tok');

  const body = JSON.parse(calls[calls.length - 1].options.body);
  assert.equal(body.state, 'Lagos');
  assert.equal(body.name, undefined);
  assert.equal(body.lga, undefined);
});

test('adminUsersApi.getUserAuditHistory GETs /admin/users/<id>/audit-history/ with bearer token', async () => {
  await adminUsersApi.getUserAuditHistory(42, 'tok');

  assert.equal(calls[calls.length - 1].url, '/api/v1/admin/users/42/audit-history/');
  assert.equal(calls[calls.length - 1].options.method, 'GET');
  assert.equal(calls[calls.length - 1].options.headers.Authorization, 'Bearer tok');
});

test('adminUsersApi.getUserAuditHistory returns parsed history', async () => {
  global.fetch = async () =>
    jsonResponse({
      history: [
        {
          type: 'role',
          previous_role: 'resident',
          new_role: 'authority',
          changed_at: '2026-01-01T00:00:00Z',
          actor_label: 'Platform administrator',
        },
      ],
    });

  const data = await adminUsersApi.getUserAuditHistory(42, 'tok');

  assert.equal(data.history.length, 1);
  assert.equal(data.history[0].type, 'role');
  assert.equal(data.history[0].new_role, 'authority');
});

// --- Stage 4F.8.x: Admin Organizations API tests ---

test('organizationsApi.list GETs /admin/organizations/ with bearer token and no params', async () => {
  await organizationsApi.list({}, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/admin/organizations/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('organizationsApi.list includes search param', async () => {
  await organizationsApi.list({ search: 'Lagos' }, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/organizations/?search=Lagos');
});

test('organizationsApi.list includes approval_status filter', async () => {
  await organizationsApi.list({ approval_status: 'pending' }, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/organizations/?approval_status=pending');
});

test('organizationsApi.list includes ordering param', async () => {
  await organizationsApi.list({ ordering: '-name' }, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/organizations/?ordering=-name');
});

test('organizationsApi.list includes page and page_size params', async () => {
  await organizationsApi.list({ page: 2, page_size: 10 }, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/organizations/?page=2&page_size=10');
});

test('organizationsApi.list combines multiple params', async () => {
  await organizationsApi.list({ search: 'Abuja', approval_status: 'pending', page: 1 }, 'tok');

  const url = calls[0].url;
  assert.ok(url.includes('search=Abuja'));
  assert.ok(url.includes('approval_status=pending'));
  assert.ok(url.includes('page=1'));
});

test('organizationsApi.list omits Authorization header when no token', async () => {
  await organizationsApi.list();

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('organizationsApi.list returns parsed paginated response', async () => {
  global.fetch = async () =>
    jsonResponse({
      count: 3,
      page: 1,
      page_size: 20,
      total_pages: 1,
      results: [
        {
          id: 1,
          name: 'Lagos State Public Works',
          code: 'LSPWC',
          state: 'Lagos',
          sectors: ['Roads', 'Drainage'],
          approval_status: 'pending',
          contact_email: 'sample@lspwc.example.com',
          contact_phone: '+234 0 000 0000',
          headquarters: 'Ikeja, Lagos',
          authority_count: 2,
        },
        {
          id: 2,
          name: 'Abuja Environmental Board',
          code: 'AEB',
          state: 'FCT Abuja',
          sectors: ['Waste management'],
          approval_status: 'approved',
          contact_email: 'sample@aeb.example.com',
          contact_phone: '+234 0 000 0000',
          headquarters: 'Abuja',
          authority_count: 1,
        },
      ],
    });

  const data = await organizationsApi.list({}, 'tok');

  assert.equal(data.count, 3);
  assert.equal(data.page, 1);
  assert.equal(data.page_size, 20);
  assert.equal(data.total_pages, 1);
  assert.equal(data.results.length, 2);
  assert.equal(data.results[0].id, 1);
  assert.equal(data.results[0].code, 'LSPWC');
  assert.equal(data.results[0].approval_status, 'pending');
  assert.equal(data.results[0].authority_count, 2);
});

test('organizationsApi.list handles 401 unauthorized', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 401,
    text: async () => JSON.stringify({ detail: 'Authentication credentials were not provided.' }),
  });

  let error;
  try {
    await organizationsApi.list({}, 'bad-token');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 401);
});

test('organizationsApi.list handles 403 forbidden', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 403,
    text: async () => JSON.stringify({ detail: 'Platform administrator role required.' }),
  });

  let error;
  try {
    await organizationsApi.list({}, 'resident-token');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 403);
});

test('organizationsApi.getDetail GETs /admin/organizations/<id>/ with bearer token', async () => {
  await organizationsApi.getDetail(7, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/admin/organizations/7/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('organizationsApi.getDetail omits Authorization header when no token', async () => {
  await organizationsApi.getDetail(7);

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('organizationsApi.getDetail returns parsed organization detail', async () => {
  global.fetch = async () =>
    jsonResponse({
      id: 7,
      name: 'Lagos State Public Works',
      code: 'LSPWC',
      state: 'Lagos',
      sectors: ['Roads', 'Drainage'],
      approval_status: 'pending',
      contact_email: 'sample@lspwc.example.com',
      contact_phone: '+234 0 000 0000',
      headquarters: 'Ikeja, Lagos',
      submitted_at: '2024-01-10T00:00:00Z',
      created_at: '2024-01-10T00:00:00Z',
      updated_at: '2024-01-10T00:00:00Z',
      authority_count: 2,
      authority_users: [
        { id: 11, name: 'Officer A', email: 'a@lspwc.example.com', is_active: true, created_at: '2024-01-11T00:00:00Z' },
        { id: 12, name: 'Officer B', email: 'b@lspwc.example.com', is_active: false, created_at: '2024-01-12T00:00:00Z' },
      ],
    });

  const data = await organizationsApi.getDetail(7, 'tok');

  assert.equal(data.id, 7);
  assert.equal(data.name, 'Lagos State Public Works');
  assert.equal(data.code, 'LSPWC');
  assert.equal(data.approval_status, 'pending');
  assert.equal(data.authority_count, 2);
  assert.equal(data.authority_users.length, 2);
  assert.equal(data.authority_users[0].email, 'a@lspwc.example.com');
  assert.equal(data.authority_users[1].is_active, false);
});

test('organizationsApi.getDetail handles 404 not found', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 404,
    text: async () => JSON.stringify({ detail: 'Organization not found.' }),
  });

  let error;
  try {
    await organizationsApi.getDetail(999, 'tok');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 404);
});

test('organizationsApi.updateDetail PATCHs /admin/organizations/<id>/ with bearer token and body', async () => {
  await organizationsApi.updateDetail(7, { name: 'Updated Name', state: 'Lagos State' }, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/admin/organizations/7/');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');

  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.name, 'Updated Name');
  assert.equal(body.state, 'Lagos State');
});

test('organizationsApi.updateDetail omits Authorization header when no token', async () => {
  await organizationsApi.updateDetail(7, { name: 'Test' });

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('organizationsApi.updateDetail returns parsed updated organization', async () => {
  global.fetch = async () =>
    jsonResponse({
      id: 7,
      name: 'Updated Name',
      code: 'LSPWC',
      state: 'Lagos State',
      sectors: ['Roads'],
      approval_status: 'pending',
    });

  const data = await organizationsApi.updateDetail(7, { name: 'Updated Name', state: 'Lagos State' }, 'tok');

  assert.equal(data.id, 7);
  assert.equal(data.name, 'Updated Name');
  assert.equal(data.state, 'Lagos State');
});

test('organizationsApi.updateDetail handles 400 protected fields', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 400,
    text: async () =>
      JSON.stringify({
        non_field_errors: ["The following fields are read-only and cannot be updated: code, approval_status"],
      }),
  });

  let error;
  try {
    await organizationsApi.updateDetail(7, { code: 'NEWCODE' }, 'tok');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 400);
  assert.ok(error.data.non_field_errors);
});

test('organizationsApi.updateApproval PATCHs /admin/organizations/<id>/approval/ with bearer token', async () => {
  await organizationsApi.updateApproval(7, 'approved', 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/admin/organizations/7/approval/');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.equal(calls[0].options.headers['Content-Type'], 'application/json');

  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.approval_status, 'approved');
});

test('organizationsApi.updateApproval sends rejected status', async () => {
  await organizationsApi.updateApproval(7, 'rejected', 'tok');

  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.approval_status, 'rejected');
});

test('organizationsApi.updateApproval omits Authorization header when no token', async () => {
  await organizationsApi.updateApproval(7, 'approved');

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('organizationsApi.updateApproval returns parsed updated organization', async () => {
  global.fetch = async () =>
    jsonResponse({
      id: 7,
      name: 'Lagos State Public Works',
      code: 'LSPWC',
      approval_status: 'approved',
    });

  const data = await organizationsApi.updateApproval(7, 'approved', 'tok');

  assert.equal(data.id, 7);
  assert.equal(data.approval_status, 'approved');
});

test('organizationsApi.updateApproval handles 400 already decided', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 400,
    text: async () =>
      JSON.stringify({
        detail: 'Cannot change approval status from approved. Organization status is final.',
      }),
  });

  let error;
  try {
    await organizationsApi.updateApproval(7, 'rejected', 'tok');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 400);
});

test('organizationsApi.updateApproval handles 404 not found', async () => {
  global.fetch = async () => ({
    ok: false,
    status: 404,
    text: async () => JSON.stringify({ detail: 'Organization not found.' }),
  });

  let error;
  try {
    await organizationsApi.updateApproval(999, 'approved', 'tok');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
  assert.equal(error.status, 404);
});

test('organizationsApi.updateApproval handles network errors', async () => {
  global.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };

  let error;
  try {
    await organizationsApi.updateApproval(7, 'approved', 'tok');
  } catch (err) {
    error = err;
  }

  assert.ok(error);
});

// --- Stage 4F.8.x: Admin Stats API tests ---

test('adminStatsApi.getUserCount GETs /admin/users/?page_size=1 and returns count', async () => {
  await adminStatsApi.getUserCount('tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/admin/users/?page_size=1');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('adminStatsApi.getUserCount returns the count field', async () => {
  global.fetch = async () =>
    jsonResponse({ count: 42, page: 1, page_size: 1, total_pages: 42, results: [] });

  const count = await adminStatsApi.getUserCount('tok');

  assert.equal(count, 42);
});

test('adminStatsApi.getUserCount omits Authorization header when no token', async () => {
  await adminStatsApi.getUserCount();

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('adminStatsApi.getReportCount GETs /reports/?page_size=1 and returns count', async () => {
  await adminStatsApi.getReportCount('tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/reports/?page_size=1');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('adminStatsApi.getReportCount returns the count field', async () => {
  global.fetch = async () =>
    jsonResponse({ count: 128, page: 1, page_size: 1, total_pages: 128, results: [] });

  const count = await adminStatsApi.getReportCount('tok');

  assert.equal(count, 128);
});

test('adminStatsApi.getOrgCountByApprovalStatus GETs /admin/organizations/?approval_status=pending&page_size=1', async () => {
  await adminStatsApi.getOrgCountByApprovalStatus('pending', 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/admin/organizations/?approval_status=pending&page_size=1');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('adminStatsApi.getOrgCountByApprovalStatus returns the count field', async () => {
  global.fetch = async () =>
    jsonResponse({ count: 3, page: 1, page_size: 1, total_pages: 3, results: [] });

  const count = await adminStatsApi.getOrgCountByApprovalStatus('pending', 'tok');

  assert.equal(count, 3);
});

test('adminStatsApi.getOrgCountByApprovalStatus works with approved status', async () => {
  await adminStatsApi.getOrgCountByApprovalStatus('approved', 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/organizations/?approval_status=approved&page_size=1');
});

test('adminStatsApi.getReportCountByStatus GETs /reports/?status=Submitted&page_size=1', async () => {
  await adminStatsApi.getReportCountByStatus('Submitted', 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/reports/?status=Submitted&page_size=1');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('adminStatsApi.getReportCountByStatus returns the count field', async () => {
  global.fetch = async () =>
    jsonResponse({ count: 17, page: 1, page_size: 1, total_pages: 17, results: [] });

  const count = await adminStatsApi.getReportCountByStatus('Submitted', 'tok');

  assert.equal(count, 17);
});

test('adminStatsApi.getFlagCount GETs /admin/reports/flags/ and returns count', async () => {
  await adminStatsApi.getFlagCount('tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/admin/reports/flags/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('adminStatsApi.getFlagCount returns the count field', async () => {
  global.fetch = async () =>
    jsonResponse({ count: 4, page: 1, page_size: 20, total_pages: 1, results: [] });

  const count = await adminStatsApi.getFlagCount('tok');

  assert.equal(count, 4);
});
test('notificationsApi.list GETs /notifications/ with auth header', async () => {
  await notificationsApi.list({}, 'tok');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/v1/notifications/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('notificationsApi.list encodes page and unread params', async () => {
  await notificationsApi.list({ page: 2, unread: 1 }, 'tok');

  assert.equal(calls[0].url, '/api/v1/notifications/?page=2&unread=1');
  assert.equal(calls[0].options.method, 'GET');
});

test('notificationsApi.unreadCount GETs /notifications/unread-count/', async () => {
  await notificationsApi.unreadCount('tok');

  assert.equal(calls[0].url, '/api/v1/notifications/unread-count/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('notificationsApi.markRead POSTs /notifications/<id>/read/', async () => {
  await notificationsApi.markRead(17, 'tok');

  assert.equal(calls[0].url, '/api/v1/notifications/17/read/');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('notificationsApi.markAllRead POSTs /notifications/read-all/', async () => {
  await notificationsApi.markAllRead('tok');

  assert.equal(calls[0].url, '/api/v1/notifications/read-all/');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('adminReportsApi.assign PATCHes assignment with organization id', async () => {
  await adminReportsApi.assign(42, 7, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/reports/42/assignment/');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[0].options.body), { organization: 7 });
});

test('adminReportsApi.assign sends null to unassign', async () => {
  await adminReportsApi.assign(42, null, 'tok');

  assert.deepEqual(JSON.parse(calls[0].options.body), { organization: null });
});

test('adminReportsApi.flags passes status filter with page', async () => {
  await adminReportsApi.flags('tok', 2, 'pending');

  assert.equal(calls[0].url, '/api/v1/admin/reports/flags/?page=2&status=pending');
  assert.equal(calls[0].options.method, 'GET');
});

test('adminReportsApi.flags passes status only when page 1', async () => {
  await adminReportsApi.flags('tok', 1, 'resolved');

  assert.equal(calls[0].url, '/api/v1/admin/reports/flags/?status=resolved');
});

test('adminReportsApi.decideFlag PATCHes flag decision payload', async () => {
  await adminReportsApi.decideFlag(11, { status: 'resolved', note: 'Confirmed.', hide_report: true }, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/reports/flags/11/');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    status: 'resolved',
    note: 'Confirmed.',
    hide_report: true,
  });
});

test('adminReportsApi.setVisibility PATCHes report visibility', async () => {
  await adminReportsApi.setVisibility(42, { is_hidden: true, note: 'Review.' }, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/reports/42/visibility/');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    is_hidden: true,
    note: 'Review.',
  });
});

test('adminReportsApi.moderationHistory GETs encoded params', async () => {
  await adminReportsApi.moderationHistory({ report_id: 42, page: 2 }, 'tok');

  assert.equal(
    calls[0].url,
    '/api/v1/admin/reports/moderation-history/?report_id=42&page=2'
  );
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('adminReportsApi.moderationHistory without params hits bare path', async () => {
  await adminReportsApi.moderationHistory({}, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/reports/moderation-history/');
});

test('categoriesApi.list with includeInactive adds query param', async () => {
  await categoriesApi.list('tok', { includeInactive: true });

  assert.equal(calls[0].url, '/api/v1/categories/?include_inactive=1');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('categoriesApi.update PATCHes category by id', async () => {
  await categoriesApi.update(5, { is_active: false, sla_hours: 24 }, 'tok');

  assert.equal(calls[0].url, '/api/v1/categories/5/');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    is_active: false,
    sla_hours: 24,
  });
});

test('authorityReportsApi.getOrganization GETs /authority/organization/ with bearer token', async () => {
  await authorityReportsApi.getOrganization('tok');

  assert.equal(calls[0].url, '/api/v1/authority/organization/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.equal(calls[0].options.credentials, 'include');
});

test('authorityReportsApi.getOrganization omits Authorization when no token', async () => {
  await authorityReportsApi.getOrganization();

  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('authorityReportsApi.uploadResolutionEvidence POSTs multipart to report path', async () => {
  const formData = new FormData();
  formData.append('caption', 'Fix complete');
  await authorityReportsApi.uploadResolutionEvidence(42, formData, 'tok');

  assert.equal(calls[0].url, '/api/v1/authority/reports/42/resolution-evidence/');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.body, formData);
  assert.equal(calls[0].options.headers['Content-Type'], undefined);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('authorityReportsApi.uploadResolutionEvidence returns parsed response', async () => {
  global.fetch = async () =>
    jsonResponse({ id: 9, caption: 'Done', image_url: 'http://x/img.jpg' });
  const data = await authorityReportsApi.uploadResolutionEvidence(
    42,
    new FormData(),
    'tok',
  );

  assert.deepEqual(data, { id: 9, caption: 'Done', image_url: 'http://x/img.jpg' });
});

test('reportsApi.uploadPhotos POSTs multipart without forcing JSON Content-Type', async () => {
  const formData = new FormData();
  await reportsApi.uploadPhotos(42, formData, 'tok');

  assert.equal(calls[0].url, '/api/v1/reports/42/photos/');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers['Content-Type'], undefined);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

// --- Phase 5: Resident onboarding, password reset, org claims ---

test('authApi.requestPasswordReset POSTs /auth/password-reset/ with email and no auth', async () => {
  await authApi.requestPasswordReset('amina@example.com');

  assert.equal(calls[0].url, '/api/v1/auth/password-reset/');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, undefined);
  assert.deepEqual(JSON.parse(calls[0].options.body), { email: 'amina@example.com' });
});

test('authApi.confirmPasswordReset POSTs /auth/password-reset/confirm/', async () => {
  const payload = {
    token: 'raw-token',
    password: 'NewSecurePass456!',
    password_confirm: 'NewSecurePass456!',
  };
  await authApi.confirmPasswordReset(payload);

  assert.equal(calls[0].url, '/api/v1/auth/password-reset/confirm/');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, undefined);
  assert.deepEqual(JSON.parse(calls[0].options.body), payload);
});

test('authApi.changePassword POSTs /auth/change-password/ with bearer token', async () => {
  const payload = {
    current_password: 'OldSecurePass123!',
    new_password: 'NewSecurePass456!',
    new_password_confirm: 'NewSecurePass456!',
  };
  await authApi.changePassword(payload, 'tok');

  assert.equal(calls[0].url, '/api/v1/auth/change-password/');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[0].options.body), payload);
});

test('adminUsersApi.assignOrganization PATCHes /admin/users/<id>/organization/', async () => {
  await adminUsersApi.assignOrganization(42, 7, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/users/42/organization/');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[0].options.body), { organization: 7 });
});

test('adminUsersApi.assignOrganization sends null to unassign', async () => {
  await adminUsersApi.assignOrganization(42, null, 'tok');

  assert.deepEqual(JSON.parse(calls[0].options.body), { organization: null });
});

test('onboardingApi.approvedOrganizations GETs /organizations/approved/ publicly', async () => {
  await onboardingApi.approvedOrganizations();

  assert.equal(calls[0].url, '/api/v1/organizations/approved/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('onboardingApi.submit POSTs /organizations/onboarding/ with bearer token', async () => {
  const payload = {
    mode: 'new',
    name: 'Ikeja Water Board',
    code: 'IKW-01',
    state: 'Lagos State',
    sectors: ['Water Supply'],
    contact_email: 'contact@ikw.example.com',
    contact_phone: '+234-801-234-5678',
  };
  await onboardingApi.submit(payload, 'tok');

  assert.equal(calls[0].url, '/api/v1/organizations/onboarding/');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[0].options.body), payload);
});

test('onboardingApi.mine GETs /organizations/onboarding/mine/', async () => {
  await onboardingApi.mine('tok');

  assert.equal(calls[0].url, '/api/v1/organizations/onboarding/mine/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('onboardingApi.listClaims GETs /admin/organization-claims/ with params', async () => {
  await onboardingApi.listClaims({ status: 'pending', page_size: 50 }, 'tok');

  const url = calls[0].url;
  assert.ok(url.startsWith('/api/v1/admin/organization-claims/?'));
  assert.ok(url.includes('status=pending'));
  assert.ok(url.includes('page_size=50'));
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
});

test('onboardingApi.listClaims GETs base path without params', async () => {
  await onboardingApi.listClaims({}, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/organization-claims/');
});

test('onboardingApi.decideClaim PATCHes /admin/organization-claims/<id>/', async () => {
  await onboardingApi.decideClaim(5, { status: 'approved' }, 'tok');

  assert.equal(calls[0].url, '/api/v1/admin/organization-claims/5/');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[0].options.body), { status: 'approved' });
});

test('organizationsApi.updateApproval includes optional reviewer note', async () => {
  await organizationsApi.updateApproval(7, 'rejected', 'tok', 'Missing documents');

  assert.equal(calls[0].url, '/api/v1/admin/organizations/7/approval/');
  assert.equal(calls[0].options.method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    approval_status: 'rejected',
    note: 'Missing documents',
  });
});

test('reportsApi.mapMarkers GETs /reports/map/ with query params', async () => {
  await reportsApi.mapMarkers({ state: 'Lagos State', limit: 500 });

  assert.equal(
    calls[0].url,
    '/api/v1/reports/map/?state=Lagos+State&limit=500'
  );
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('reportsApi.mapMarkers without params GETs /reports/map/', async () => {
  await reportsApi.mapMarkers();

  assert.equal(calls[0].url, '/api/v1/reports/map/');
});

test('reportsApi.locations GETs /reports/locations/', async () => {
  await reportsApi.locations();

  assert.equal(calls[0].url, '/api/v1/reports/locations/');
  assert.equal(calls[0].options.method, 'GET');
});


test('analyticsApi.adminOverview GETs /admin/analytics/ with months param', async () => {
  await analyticsApi.adminOverview({ months: 12 }, 'admin-tok');

  assert.equal(calls[0].url, '/api/v1/admin/analytics/?months=12');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer admin-tok');
});

test('analyticsApi.adminOverview without params GETs base path', async () => {
  await analyticsApi.adminOverview({}, 'admin-tok');

  assert.equal(calls[0].url, '/api/v1/admin/analytics/');
});

test('analyticsApi.authorityOverview GETs /authority/analytics/', async () => {
  await analyticsApi.authorityOverview({ months: 3 }, 'auth-tok');

  assert.equal(calls[0].url, '/api/v1/authority/analytics/?months=3');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer auth-tok');
});

test('analyticsApi.authorityExportCsv requests CSV with auth header and parses filename', async () => {
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      status: 200,
      headers: { get: (name) => (name === 'Content-Disposition' ? 'attachment; filename="ORGA-reports.csv"' : null) },
      blob: async () => ({ size: 2048 }),
    };
  };

  const result = await analyticsApi.authorityExportCsv('auth-tok');

  assert.equal(calls[0].url, '/api/v1/authority/analytics/export/');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer auth-tok');
  assert.equal(calls[0].options.credentials, 'include');
  assert.equal(result.filename, 'ORGA-reports.csv');
  assert.equal(result.size, 2048);
});

test('analyticsApi.adminExportCsv surfaces errors with status', async () => {
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return {
      ok: false,
      status: 403,
      text: async () => JSON.stringify({ detail: 'Platform administrator role required.' }),
    };
  };

  await assert.rejects(
    () => analyticsApi.adminExportCsv('res-tok'),
    (err) => err.status === 403 && /administrator role required/.test(err.message)
  );
  assert.equal(calls[0].url, '/api/v1/admin/analytics/export/');
});

test('triageApi overview methods build scoped paths with params', async () => {
  const { triageApi } = await import('./civicService.js');
  await triageApi.adminOverview({ limit: 5 }, 'tok');
  assert.equal(calls[0].url, '/api/v1/admin/triage/?limit=5');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok');

  await triageApi.authorityOverview({}, 'tok');
  assert.equal(calls[1].url, '/api/v1/authority/triage/');
});

test('triageApi report methods hit admin and authority routes', async () => {
  const { triageApi } = await import('./civicService.js');
  await triageApi.adminReport(7, 'tok');
  assert.equal(calls[0].url, '/api/v1/admin/reports/7/triage/');
  await triageApi.authorityReport(7, 'tok');
  assert.equal(calls[1].url, '/api/v1/authority/reports/7/triage/');
  await triageApi.adminRefresh(7, 'tok');
  assert.equal(calls[2].url, '/api/v1/admin/reports/7/triage/refresh/');
  assert.equal(calls[2].options.method, 'POST');
  await triageApi.authorityRefresh(7, 'tok');
  assert.equal(calls[3].url, '/api/v1/authority/reports/7/triage/refresh/');

  await triageApi.adminApply(7, { decision: 'accept' }, 'tok');
  assert.equal(calls[4].url, '/api/v1/admin/reports/7/triage/apply/');
  assert.equal(calls[4].options.method, 'POST');
  assert.equal(calls[4].options.body, JSON.stringify({ decision: 'accept' }));
  await triageApi.authorityApply(7, { decision: 'override', priority: 'High' }, 'tok');
  assert.equal(calls[5].url, '/api/v1/authority/reports/7/triage/apply/');
});

test('aiApi exposes status, suggestion, generation and decision routes', async () => {
  const { aiApi } = await import('./civicService.js');
  await aiApi.adminStatus('tok');
  assert.equal(calls[0].url, '/api/v1/admin/ai/status/');
  await aiApi.authorityStatus('tok');
  assert.equal(calls[1].url, '/api/v1/authority/ai/status/');
  await aiApi.adminSuggestions(9, 'tok');
  assert.equal(calls[2].url, '/api/v1/admin/reports/9/ai-suggestions/');
  await aiApi.authoritySuggestions(9, 'tok');
  assert.equal(calls[3].url, '/api/v1/authority/reports/9/ai-suggestions/');
  await aiApi.adminGenerate(9, 'tok');
  assert.equal(calls[4].url, '/api/v1/admin/reports/9/ai-suggestions/');
  assert.equal(calls[4].options.method, 'POST');
  await aiApi.authorityGenerate(9, 'tok');
  assert.equal(calls[5].url, '/api/v1/authority/reports/9/ai-suggestions/');
  await aiApi.adminDecide(9, 12, { decision: 'accept', note: 'Looks right' }, 'tok');
  assert.equal(calls[6].url, '/api/v1/admin/reports/9/ai-suggestions/12/decision/');
  assert.equal(calls[6].options.method, 'POST');
  assert.equal(calls[6].options.body, JSON.stringify({ decision: 'accept', note: 'Looks right' }));
  await aiApi.authorityDecide(9, 12, { decision: 'reject' }, 'tok');
  assert.equal(calls[7].url, '/api/v1/authority/reports/9/ai-suggestions/12/decision/');
  assert.equal(calls[7].options.body, JSON.stringify({ decision: 'reject' }));
});
