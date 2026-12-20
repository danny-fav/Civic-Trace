import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ASSISTANT_NAME,
  ASSISTANT_KNOWLEDGE,
  SUPPORT_EMAIL,
  answerQuestion,
  buildGreeting,
  canAccessPath,
  detectIntent,
  gateActionsForRole,
  getPageContext,
  getQuickPrompts,
  getSuggestedActions,
  getWelcomeMessage,
  normalizePath,
  normalizeRole,
  parseReportSearchQuery,
  resolveRole,
} from './assistantKnowledge.js';
import {
  ISSUE_CATEGORIES,
  REPORT_FLAG_REASONS,
  REPORT_STATUSES,
  USER_ROLES,
} from './civicConstants.js';

const ctx = (role = USER_ROLES.GUEST, pathname = '/', currentUser = null) => ({
  role,
  pathname,
  currentUser,
});

test('normalizeRole defaults unknown roles to guest and resolveRole reads users', () => {
  assert.equal(normalizeRole('resident'), 'resident');
  assert.equal(normalizeRole('authority'), 'authority');
  assert.equal(normalizeRole('admin'), 'admin');
  assert.equal(normalizeRole('superuser'), 'guest');
  assert.equal(normalizeRole(undefined), 'guest');
  assert.equal(resolveRole(null), 'guest');
  assert.equal(resolveRole({ role: 'admin' }), 'admin');
  assert.equal(resolveRole({ role: 'unknown' }), 'guest');
});

test('normalizePath strips query, hash, and trailing slashes', () => {
  assert.equal(normalizePath('/reports?q=flood#top'), '/reports');
  assert.equal(normalizePath('/reports/'), '/reports');
  assert.equal(normalizePath('/'), '/');
  assert.equal(normalizePath(''), '/');
  assert.equal(normalizePath('about'), '/about');
});

test('page context matches static and parameterized routes', () => {
  assert.equal(getPageContext('/').key, 'home');
  assert.equal(getPageContext('/reports').key, 'explore');
  assert.equal(getPageContext('/reports/new').key, 'submit');
  assert.equal(getPageContext('/reports/42/edit').key, 'editReport');
  assert.equal(getPageContext('/reports/42').key, 'reportDetails');
  assert.equal(getPageContext('/reports/42?tab=comments').key, 'reportDetails');
  assert.equal(getPageContext('/about').key, 'about');
  assert.equal(getPageContext('/dashboard/reports').key, 'residentReports');
  assert.equal(getPageContext('/authority/reports/7').key, 'authorityReportDetail');
  assert.equal(getPageContext('/admin/categories').key, 'adminCategories');
  assert.equal(getPageContext('/not-a-real-page').key, 'notFound');
});

test('route access follows role guards', () => {
  assert.equal(canAccessPath('/', USER_ROLES.GUEST), true);
  assert.equal(canAccessPath('/reports', USER_ROLES.GUEST), true);
  assert.equal(canAccessPath('/reports/9', USER_ROLES.GUEST), true);
  assert.equal(canAccessPath('/reports/new', USER_ROLES.GUEST), false);
  assert.equal(canAccessPath('/reports/new', USER_ROLES.RESIDENT), true);
  assert.equal(canAccessPath('/reports/new', USER_ROLES.AUTHORITY), false);
  assert.equal(canAccessPath('/dashboard', USER_ROLES.GUEST), false);
  assert.equal(canAccessPath('/dashboard', USER_ROLES.RESIDENT), true);
  assert.equal(canAccessPath('/dashboard', USER_ROLES.ADMIN), false);
  assert.equal(canAccessPath('/onboarding/organization', USER_ROLES.GUEST), false);
  assert.equal(canAccessPath('/onboarding/organization', USER_ROLES.RESIDENT), true);
  assert.equal(canAccessPath('/onboarding/organization', USER_ROLES.AUTHORITY), true);
  assert.equal(canAccessPath('/onboarding/organization', USER_ROLES.ADMIN), false);
  assert.equal(canAccessPath('/profile', USER_ROLES.GUEST), false);
  assert.equal(canAccessPath('/profile', USER_ROLES.ADMIN), true);
  assert.equal(canAccessPath('/authority/reports', USER_ROLES.RESIDENT), false);
  assert.equal(canAccessPath('/authority/reports', USER_ROLES.AUTHORITY), true);
  assert.equal(canAccessPath('/admin/users', USER_ROLES.AUTHORITY), false);
  assert.equal(canAccessPath('/admin/users', USER_ROLES.ADMIN), true);
  assert.equal(canAccessPath('/some-unknown-path', USER_ROLES.GUEST), true);
});

test('greeting is role, page, and user aware', () => {
  const guest = buildGreeting({ role: USER_ROLES.GUEST, pathname: '/reports' });
  assert.match(guest, new RegExp(ASSISTANT_NAME));
  assert.match(guest, /Explore reports/);
  assert.match(guest, /Sign in or create/i);

  const resident = buildGreeting({
    role: USER_ROLES.RESIDENT,
    currentUser: { name: 'Amaka Obi', role: 'resident' },
    pathname: '/dashboard',
  });
  assert.match(resident, /^Hi Amaka/);
  assert.match(resident, /Resident dashboard/);
  assert.match(resident, /resident workspace/i);

  const authority = buildGreeting({ role: USER_ROLES.AUTHORITY, pathname: '/authority' });
  assert.match(authority, /authority workspace/i);

  const admin = buildGreeting({ role: USER_ROLES.ADMIN, pathname: '/admin/users' });
  assert.match(admin, /User management/);
  assert.match(admin, /admin workspace/i);

  const missing = buildGreeting({ role: USER_ROLES.GUEST, pathname: '/does-not-exist' });
  assert.match(missing, /find your way/i);
});

test('welcome message includes suggested actions for the role', () => {
  const resident = getWelcomeMessage({
    role: USER_ROLES.RESIDENT,
    currentUser: { name: 'Tunde', role: 'resident' },
    pathname: '/dashboard',
  });
  assert.match(resident.text, /Hi Tunde/);
  assert.ok(resident.actions.length > 0);
  assert.ok(resident.actions.length <= 3);
  assert.ok(resident.actions.every((action) => action.to.startsWith('/')));

  const guest = getWelcomeMessage({ role: USER_ROLES.GUEST, pathname: '/' });
  assert.ok(guest.actions.some((action) => action.to === '/register'));
});

test('quick prompts are page-aware, deduplicated, and role-aware', () => {
  const resident = getQuickPrompts({
    role: USER_ROLES.RESIDENT,
    pathname: '/reports/new',
    limit: 4,
  });
  assert.equal(resident.length, 4);
  assert.equal(new Set(resident.map((item) => item.toLowerCase())).size, 4);
  assert.ok(resident.some((item) => /photo/i.test(item)));

  const authority = getQuickPrompts({
    role: USER_ROLES.AUTHORITY,
    pathname: '/authority/reports',
    limit: 4,
  });
  assert.ok(authority.some((item) => /status|evidence|triage|ai/i.test(item)));
});

test('suggested actions are gated and exclude the current page', () => {
  const guestOnHome = getSuggestedActions({ role: USER_ROLES.GUEST, pathname: '/' });
  assert.ok(guestOnHome.some((action) => action.to === '/register'));
  assert.ok(!guestOnHome.some((action) => action.to === '/'));

  const guestOnSubmit = getSuggestedActions({ role: USER_ROLES.GUEST, pathname: '/reports/new' });
  assert.ok(!guestOnSubmit.some((action) => action.to === '/reports/new'));
  assert.ok(guestOnSubmit.some((action) => action.to === '/login'));

  const resident = getSuggestedActions({ role: USER_ROLES.RESIDENT, pathname: '/dashboard' });
  assert.ok(resident.some((action) => action.to === '/reports/new'));
  assert.ok(!resident.some((action) => action.to === '/dashboard'));
  assert.ok(!resident.some((action) => action.to.startsWith('/admin')));
});

test('gateActionsForRole keeps public actions, swaps guest protected links to sign in, and drops forbidden links', () => {
  const actions = [
    { label: 'Submit', to: '/reports/new' },
    { label: 'Submit again', to: '/reports/new' },
    { label: 'Admin users', to: '/admin/users' },
    { label: 'Explore', to: '/reports' },
  ];

  const guest = gateActionsForRole(actions, USER_ROLES.GUEST);
  assert.deepEqual(
    guest.map((action) => action.to),
    ['/login', '/reports']
  );
  assert.equal(guest[0].label, 'Sign in to continue');

  const resident = gateActionsForRole(actions, USER_ROLES.RESIDENT);
  assert.deepEqual(
    resident.map((action) => action.to),
    ['/reports/new', '/reports']
  );

  const admin = gateActionsForRole(actions, USER_ROLES.ADMIN);
  assert.ok(admin.some((action) => action.to === '/admin/users'));

  const merged = gateActionsForRole(
    [
      { label: 'Submit', to: '/reports/new' },
      { label: 'Sign in', to: '/login' },
    ],
    USER_ROLES.GUEST
  );
  assert.equal(merged.filter((action) => action.to === '/login').length, 1);
});

test('parseReportSearchQuery extracts natural keyword searches only', () => {
  assert.equal(parseReportSearchQuery('show me reports about flooding in Lagos'), 'flooding in Lagos');
  assert.equal(parseReportSearchQuery('Are there reports on potholes?'), 'potholes');
  assert.equal(parseReportSearchQuery('find reports for streetlights'), 'streetlights');
  assert.equal(parseReportSearchQuery('search potholes in reports'), 'potholes');
  assert.equal(parseReportSearchQuery('reports regarding blocked drains'), 'blocked drains');
  assert.equal(parseReportSearchQuery('find reports near me'), null);
  assert.equal(parseReportSearchQuery('show reports for me'), null);
  assert.equal(parseReportSearchQuery('How do I search reports about flooding?'), null);
  assert.equal(parseReportSearchQuery('What reports exist?'), null);
  assert.equal(parseReportSearchQuery(''), null);
});

test('report search intent returns an explore action with encoded query', () => {
  const response = answerQuestion('show me reports about flooding in Lagos', ctx('guest'));
  assert.equal(response.intent, 'report_search');
  assert.equal(response.actions[0].to, '/reports?q=flooding%20in%20Lagos');
  assert.match(response.text, /flooding in Lagos/);
  assert.match(response.actions[0].label, /flooding in Lagos/);
});

test('detectIntent recognizes key site topics', () => {
  const cases = [
    ['How do I submit a report?', 'submit_report'],
    ['What do report statuses mean?', 'statuses'],
    ['What does Under Review mean?', 'statuses'],
    ['Which categories can I report?', 'categories'],
    ['What is the SLA for drainage?', 'categories'],
    ['How do I support a report?', 'support'],
    ['How do I comment on a report?', 'comments'],
    ['How do I share a report?', 'share'],
    ['How do I flag inappropriate content?', 'flag'],
    ['How do notifications work?', 'notifications'],
    ['How do I track my reports?', 'track'],
    ['Can I edit my report?', 'edit_report'],
    ['How do I reset my password?', 'password'],
    ['How do I create an account?', 'register'],
    ['How do I sign in?', 'login'],
    ['How do I get an authority account?', 'organization'],
    ['How do I update a report status?', 'status_transitions'],
    ['How do I upload resolution evidence?', 'evidence'],
    ['What photos can I upload?', 'photos'],
    ['How does AI triage work?', 'ai'],
    ['How do I manage users?', 'admin'],
    ['Where is the report queue?', 'authority'],
    ['How is my privacy protected?', 'privacy'],
    ['How do I contact support?', 'contact'],
    ['How do I update my profile?', 'profile'],
    ['How do I search reports?', 'explore'],
    ['What is CivicTrace?', 'about'],
    ['Where am I?', 'page_help'],
    ['Hello', 'greeting'],
    ['Thanks!', 'thanks'],
    ['What can you do?', 'help'],
    ['', 'empty'],
    ['What is the weather today?', 'fallback'],
  ];
  for (const [question, expected] of cases) {
    assert.equal(detectIntent(question, { role: 'guest', pathname: '/' }), expected, question);
  }
});

test('submit report answers adapt to resident, guest, and authority roles', () => {
  const resident = answerQuestion('How do I submit a report?', ctx('resident'));
  assert.equal(resident.intent, 'submit_report');
  assert.ok(resident.actions.some((action) => action.to === '/reports/new'));
  assert.match(resident.text, /up to 4 optional photos/i);
  assert.match(resident.text, /Submitted status/);

  const guest = answerQuestion('How do I submit a report?', ctx('guest'));
  assert.match(guest.text, /resident account/i);
  assert.ok(!guest.actions.some((action) => action.to === '/reports/new'));
  assert.ok(guest.actions.some((action) => action.to === '/login'));
  assert.ok(guest.actions.some((action) => action.to === '/register'));
  assert.ok(guest.actions.every((action) => canAccessPath(action.to, 'guest')));

  const authority = answerQuestion('How do I submit a report?', ctx('authority'));
  assert.match(authority.text, /Only resident accounts/i);
  assert.ok(authority.actions.every((action) => action.to.startsWith('/authority')));
});

test('edit report guidance is limited to resident-owned Submitted reports', () => {
  const resident = answerQuestion('Can I edit my report?', ctx('resident'));
  assert.equal(resident.intent, 'edit_report');
  assert.match(resident.text, /only while its status is still Submitted/i);
  assert.ok(resident.actions.some((action) => action.to === '/dashboard/reports'));

  const guest = answerQuestion('Can I edit my report?', ctx('guest'));
  assert.match(guest.text, /only available to the resident who owns the report/i);
  assert.ok(!guest.actions.some((action) => action.to === '/reports/new'));

  const authority = answerQuestion('Can I edit my report?', ctx('authority'));
  assert.match(authority.text, /do not edit resident report fields/i);
});

test('status transition answers differ for authority, admin, and residents', () => {
  const authority = answerQuestion('What status changes can I make?', ctx('authority'));
  assert.equal(authority.intent, 'status_transitions');
  assert.match(authority.text, /Submitted -> Under Review/);
  assert.match(authority.text, /In Progress -> Resolved/);
  assert.match(authority.text, /A reason is required/i);
  assert.match(authority.text, /cannot transition Resolved or Rejected/);
  assert.ok(authority.actions.some((action) => action.to === '/authority/reports'));

  const admin = answerQuestion('How do I update a report status?', ctx('admin'));
  assert.equal(admin.intent, 'status_transitions');
  assert.match(admin.text, /reopen Resolved or Rejected reports to Under Review/i);
  assert.ok(admin.actions.some((action) => action.to === '/admin/reports'));

  const resident = answerQuestion('How do I update a report status?', ctx('resident'));
  assert.match(resident.text, /Residents cannot change statuses/i);
  assert.ok(!resident.actions.some((action) => action.to.startsWith('/authority')));
  assert.ok(resident.actions.every((action) => canAccessPath(action.to, 'resident')));
});

test('resolution evidence is limited to Resolved reports and 4 photos', () => {
  const authority = answerQuestion('How do I upload resolution evidence?', ctx('authority'));
  assert.equal(authority.intent, 'evidence');
  assert.match(authority.text, /only after the report is marked Resolved/i);
  assert.match(authority.text, /Up to 4 resolution evidence photos/i);
  assert.match(authority.text, /JPEG, PNG, or WebP/);
  assert.ok(authority.actions.some((action) => action.to === '/authority/reports'));

  const guest = answerQuestion('How do I upload resolution evidence?', ctx('guest'));
  assert.match(guest.text, /uploaded by authority staff/i);
  assert.ok(guest.actions.every((action) => canAccessPath(action.to, 'guest')));
});

test('report photos answer covers limits, formats, and optimisation', () => {
  const response = answerQuestion('What photos can I upload?', ctx('resident'));
  assert.equal(response.intent, 'photos');
  assert.match(response.text, /up to 4/i);
  assert.match(response.text, /JPEG, PNG, or WebP/);
  assert.match(response.text, /5 MB/);
  assert.match(response.text, /resized, compressed/i);
});

test('statuses answer lists all statuses and explains the matched one', () => {
  const all = answerQuestion('What do report statuses mean?', ctx('guest'));
  assert.equal(all.intent, 'statuses');
  for (const status of REPORT_STATUSES) {
    assert.ok(all.text.includes(status), status);
  }

  const single = answerQuestion('What does Needs Information mean?', ctx('resident'));
  assert.equal(single.intent, 'statuses');
  assert.match(single.text, /^Needs Information:/);
  assert.match(single.text, /seven statuses/i);
});

test('categories answer includes site categories, SLA hours, and lead agencies', () => {
  const all = answerQuestion('Which categories can I report?', ctx('guest'));
  assert.equal(all.intent, 'categories');
  for (const category of ISSUE_CATEGORIES) {
    assert.ok(all.text.includes(category.label), category.label);
    assert.ok(all.text.includes(`${category.slaHours}-hour SLA`), category.id);
    assert.ok(all.text.includes(category.leadAgency), category.id);
  }
  assert.ok(all.actions.every((action) => canAccessPath(action.to, 'guest')));

  const drainage = answerQuestion('What is the SLA for drainage?', ctx('guest'));
  assert.equal(drainage.intent, 'categories');
  assert.match(drainage.text, /Drainage and flooding/);
  assert.match(drainage.text, /36-hour SLA/);
  assert.match(drainage.text, /Other categories and SLA targets/);
});

test('contact, privacy, about, and fallback answers stay grounded in site content', () => {
  const contact = answerQuestion('How do I contact support?', ctx('guest'));
  assert.equal(contact.intent, 'contact');
  assert.ok(contact.text.includes(SUPPORT_EMAIL));
  assert.ok(contact.actions.some((action) => action.to === '/about#contact'));

  const privacy = answerQuestion('How is my privacy protected?', ctx('guest'));
  assert.equal(privacy.intent, 'privacy');
  assert.match(privacy.text, /NDPR/);
  assert.ok(privacy.actions.some((action) => action.to === '/about#privacy'));

  const about = answerQuestion('What is CivicTrace?', ctx('guest'));
  assert.equal(about.intent, 'about');
  assert.match(about.text, /Nigeria-focused civic technology platform/);

  const fallback = answerQuestion('What is the weather today?', ctx('guest'));
  assert.equal(fallback.intent, 'fallback');
  assert.ok(fallback.text.includes(SUPPORT_EMAIL));
  assert.ok(fallback.actions.length > 0);
  assert.ok(fallback.actions.every((action) => canAccessPath(action.to, 'guest')));
});

test('role-restricted questions do not leak restricted actions', () => {
  const residentAdmin = answerQuestion('How do I manage users?', ctx('resident'));
  assert.match(residentAdmin.text, /platform administrator account/i);
  assert.ok(!residentAdmin.actions.some((action) => action.to.startsWith('/admin')));
  assert.ok(residentAdmin.actions.every((action) => canAccessPath(action.to, 'resident')));

  const guestAuthority = answerQuestion('How does the authority queue work?', ctx('guest'));
  assert.match(guestAuthority.text, /authority staff account/i);
  assert.ok(!guestAuthority.actions.some((action) => action.to.startsWith('/authority')));
  assert.ok(guestAuthority.actions.every((action) => canAccessPath(action.to, 'guest')));

  const residentOrg = answerQuestion('How do I get an authority account?', ctx('resident'));
  assert.ok(residentOrg.actions.some((action) => action.to === '/onboarding/organization'));
  assert.ok(residentOrg.actions.every((action) => canAccessPath(action.to, 'resident')));
});

test('support action on a report details page targets the real report path', () => {
  const guest = answerQuestion('How do I support a report?', ctx('guest', '/reports/17'));
  assert.equal(guest.intent, 'support');
  assert.ok(guest.actions.some((action) => action.to === '/reports/17'));
  assert.ok(guest.actions.some((action) => action.to === '/login'));
  assert.ok(!guest.actions.some((action) => action.to.includes(':id')));

  const resident = answerQuestion('How do I support a report?', ctx('resident', '/reports/17'));
  assert.ok(resident.actions.some((action) => action.to === '/reports/17'));
  assert.ok(!resident.actions.some((action) => action.to === '/login'));
});

test('page help uses the current pathname and reports access requirements', () => {
  const resident = answerQuestion('Where am I?', ctx('resident', '/authority/reports'));
  assert.equal(resident.intent, 'page_help');
  assert.match(resident.text, /Report queue page \(\/authority\/reports\)/);
  assert.match(resident.text, /requires an authority staff account/i);
  assert.ok(!resident.actions.some((action) => action.to === '/authority/reports'));

  const admin = answerQuestion('What can I do on this page?', ctx('admin', '/admin/categories'));
  assert.equal(admin.intent, 'page_help');
  assert.match(admin.text, /Category management page/);
  assert.ok(admin.actions.some((action) => action.to === '/admin'));
});

test('answerQuestion prefers the authenticated user role over the fallback role', () => {
  const response = answerQuestion('How do I submit a report?', {
    role: USER_ROLES.GUEST,
    currentUser: { name: 'Ada', role: USER_ROLES.RESIDENT },
    pathname: '/reports/new',
  });
  assert.match(response.text, /Submit a report/);
  assert.ok(response.actions.some((action) => action.to === '/reports/new'));
});

test('every answer action is an internal accessible route with no route parameters', () => {
  const questions = [
    'How do I submit a report?',
    'What do report statuses mean?',
    'What is the SLA for drainage?',
    'How do I track my reports?',
    'How do I support a report?',
    'How do I flag a report?',
    'How do I get an authority account?',
    'How do I triage the queue?',
    'How do I manage categories?',
    'How do I upload resolution evidence?',
    'How does AI triage work?',
    'How do I reset my password?',
    'show me reports about flooding in Lagos',
    'Something unrelated to the site',
  ];
  for (const role of Object.values(USER_ROLES)) {
    for (const question of questions) {
      const response = answerQuestion(question, ctx(role, '/reports/5'));
      for (const action of response.actions) {
        assert.ok(action.label, question);
        assert.ok(action.to.startsWith('/'), `${role}: ${question}: ${action.to}`);
        assert.ok(!action.to.startsWith('//'), `${role}: ${question}: ${action.to}`);
        assert.ok(!action.to.includes(':'), `${role}: ${question}: ${action.to}`);
        assert.ok(canAccessPath(action.to, role), `${role}: ${question}: ${action.to}`);
      }
    }
  }
});

test('assistant knowledge mirrors site constants', () => {
  assert.equal(ASSISTANT_KNOWLEDGE.supportEmail, SUPPORT_EMAIL);
  assert.equal(ASSISTANT_KNOWLEDGE.assistantName, ASSISTANT_NAME);
  assert.deepEqual(Object.keys(ASSISTANT_KNOWLEDGE.reportStatusHelp), REPORT_STATUSES);
  assert.deepEqual(
    ASSISTANT_KNOWLEDGE.flagReasonLabels,
    REPORT_FLAG_REASONS.map((reason) => reason.label)
  );
});
