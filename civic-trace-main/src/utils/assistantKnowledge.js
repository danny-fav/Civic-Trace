import {
  ISSUE_CATEGORIES,
  REPORT_FLAG_REASONS,
  REPORT_STATUSES,
  USER_ROLES,
} from './civicConstants.js';

/**
 * Site-grounded knowledge and response engine for the CivicTrace Assistant.
 *
 * This module is intentionally dependency-free and deterministic so it can be
 * unit-tested in Node and used without any network or AI configuration.
 * Replies are derived only from the pages, features, and constants of the
 * website. Actions are plain route descriptors that the UI turns into
 * client-side navigation.
 */

export const ASSISTANT_NAME = 'CivicTrace Assistant';
export const SUPPORT_EMAIL = 'support@civictrace.ng';

const ROLE_VALUES = [USER_ROLES.RESIDENT, USER_ROLES.AUTHORITY, USER_ROLES.ADMIN];

const ROLE_LABELS = {
  [USER_ROLES.GUEST]: 'visitor',
  [USER_ROLES.RESIDENT]: 'resident',
  [USER_ROLES.AUTHORITY]: 'authority staff',
  [USER_ROLES.ADMIN]: 'platform administrator',
};

const ACCESS_ROLES = {
  public: [USER_ROLES.GUEST, USER_ROLES.RESIDENT, USER_ROLES.AUTHORITY, USER_ROLES.ADMIN],
  authenticated: [USER_ROLES.RESIDENT, USER_ROLES.AUTHORITY, USER_ROLES.ADMIN],
  resident: [USER_ROLES.RESIDENT],
  authority: [USER_ROLES.AUTHORITY],
  admin: [USER_ROLES.ADMIN],
  resident_authority: [USER_ROLES.RESIDENT, USER_ROLES.AUTHORITY],
};

const ACCESS_REQUIREMENT_TEXT = {
  authenticated: 'a signed-in account',
  resident: 'a resident account',
  authority: 'an authority staff account',
  admin: 'a platform administrator account',
  resident_authority: 'a resident or authority staff account',
};

const REPORT_STATUS_HELP = {
  Submitted: 'The report has been received and is waiting for authority triage. Residents can still edit a Submitted report.',
  'Under Review': 'Authority staff are checking the details, location, and priority.',
  'Needs Information': 'More detail is required from the reporter. Check notifications and comments, then respond with the missing information.',
  Accepted: 'The responsible authority has validated and accepted the report.',
  'In Progress': 'Repair or intervention work is underway.',
  Resolved: 'Work is marked complete. Authorities can attach resolution evidence to show the outcome.',
  Rejected: 'The report was not accepted; the reason is recorded in the report timeline. Platform admins can reopen a Rejected or Resolved report to Under Review.',
};

const FLAG_REASON_LABELS = REPORT_FLAG_REASONS.map((reason) => reason.label);

const ROUTES = [
  {
    key: 'home',
    pattern: /^\/$/,
    path: '/',
    title: 'Home',
    access: 'public',
    summary:
      'The CivicTrace home page introduces the platform, shows recent public reports and platform statistics, and links to exploring or reporting issues.',
    quickPrompts: ['How do I report an issue?', 'How do I track a report?'],
    actions: [
      { label: 'Explore reports', to: '/reports' },
      { label: 'Report an issue', to: '/reports/new' },
      { label: 'About CivicTrace', to: '/about' },
    ],
  },
  {
    key: 'explore',
    pattern: /^\/reports$/,
    path: '/reports',
    title: 'Explore reports',
    access: 'public',
    summary:
      'Search public reports by keyword, reference ID, street, or LGA; filter by category, status, state, and LGA; sort the list; and switch between List & Map, List only, and Map only views.',
    quickPrompts: ['How do I search reports?', 'What do report statuses mean?', 'How do filters work?'],
    actions: [
      { label: 'Open Explore reports', to: '/reports' },
      { label: 'Report an issue', to: '/reports/new' },
    ],
  },
  {
    key: 'submit',
    pattern: /^\/reports\/new$/,
    path: '/reports/new',
    title: 'Submit a report',
    access: 'resident',
    summary:
      'Residents submit an infrastructure report with a title, category, description, state, LGA, street/location description, an optional map pin or coordinates, and up to 4 supporting photos.',
    quickPrompts: ['What photos can I upload?', 'Can I edit my report later?', 'Which categories can I report?'],
    actions: [
      { label: 'My reports', to: '/dashboard/reports' },
      { label: 'Explore reports', to: '/reports' },
    ],
  },
  {
    key: 'editReport',
    pattern: /^\/reports\/[^/]+\/edit$/,
    path: '/reports/:id/edit',
    title: 'Edit report',
    access: 'resident',
    summary:
      'Residents can update the details of one of their own reports while it is still in Submitted status. Editing closes once the report moves past Submitted.',
    quickPrompts: ['Why can I not edit my report?', 'What do report statuses mean?'],
    actions: [
      { label: 'My reports', to: '/dashboard/reports' },
      { label: 'Explore reports', to: '/reports' },
    ],
  },
  {
    key: 'reportDetails',
    pattern: /^\/reports\/[^/]+$/,
    path: '/reports/:id',
    title: 'Report details',
    access: 'public',
    summary:
      'View a single report with its status timeline, location and photos, support count, sharing buttons, comments, and a moderation flag option.',
    quickPrompts: ['How do I support a report?', 'How do I flag inappropriate content?', 'What do report statuses mean?'],
    actions: [
      { label: 'Back to Explore reports', to: '/reports' },
      { label: 'Report an issue', to: '/reports/new' },
    ],
  },
  {
    key: 'about',
    pattern: /^\/about$/,
    path: '/about',
    title: 'About CivicTrace',
    access: 'public',
    summary:
      'Learn about CivicTrace, supported issue categories, the seven-stage report lifecycle, privacy and terms (NDPR alignment), and the support contact.',
    quickPrompts: ['What is CivicTrace?', 'How is my privacy protected?', 'How do I contact support?'],
    actions: [{ label: 'Explore reports', to: '/reports' }],
  },
  {
    key: 'login',
    pattern: /^\/login$/,
    path: '/login',
    title: 'Sign in',
    access: 'public',
    summary:
      'Sign in with your CivicTrace email and password. After sign-in you are taken to the workspace for your role: resident, authority, or admin.',
    quickPrompts: ['How do I reset my password?', 'How do I create an account?'],
    actions: [
      { label: 'Create an account', to: '/register' },
      { label: 'Forgot password', to: '/forgot-password' },
    ],
  },
  {
    key: 'register',
    pattern: /^\/register$/,
    path: '/register',
    title: 'Create an account',
    access: 'public',
    summary:
      'Registration creates a resident account with your name, email, password, state, and LGA. Authority staff access is requested separately through organization onboarding.',
    quickPrompts: ['How do I get an authority account?', 'How do I reset my password?'],
    actions: [
      { label: 'Sign in', to: '/login' },
      { label: 'Organization onboarding', to: '/onboarding/organization' },
    ],
  },
  {
    key: 'forgotPassword',
    pattern: /^\/forgot-password$/,
    path: '/forgot-password',
    title: 'Forgot password',
    access: 'public',
    summary: 'Request a password reset link by email.',
    quickPrompts: ['How do I reset my password?', 'How do I sign in?'],
    actions: [{ label: 'Back to sign in', to: '/login' }],
  },
  {
    key: 'resetPassword',
    pattern: /^\/reset-password$/,
    path: '/reset-password',
    title: 'Reset password',
    access: 'public',
    summary: 'Set a new password using the reset link from your email.',
    quickPrompts: ['I did not get the reset email', 'How do I sign in?'],
    actions: [{ label: 'Back to sign in', to: '/login' }],
  },
  {
    key: 'onboarding',
    pattern: /^\/onboarding\/organization$/,
    path: '/onboarding/organization',
    title: 'Organization onboarding',
    access: 'resident_authority',
    summary:
      'Residents and authority staff can submit an organization access request or claim an already approved organization. Platform admins review requests and claims.',
    quickPrompts: ['How do I get an authority account?', 'Who approves organization requests?'],
    actions: [{ label: 'Back to workspace', to: '/dashboard' }],
  },
  {
    key: 'accountProfile',
    pattern: /^\/profile$/,
    path: '/profile',
    title: 'Account profile',
    access: 'authenticated',
    summary:
      'Update your name, state, and LGA and change your password. Email and role are read-only. Resident and authority workspaces also have their own profile pages.',
    quickPrompts: ['How do I change my password?', 'How do I update my profile?'],
    actions: [{ label: 'Back to workspace', to: '/dashboard' }],
  },
  {
    key: 'residentDashboard',
    pattern: /^\/dashboard$/,
    path: '/dashboard',
    title: 'Resident dashboard',
    access: 'resident',
    summary:
      'Your resident home shows a greeting for your location, summary counts for your reports, and quick links to submit, track, and review updates.',
    quickPrompts: ['How do I submit a report?', 'How do I track my reports?', 'How do I see notifications?'],
    actions: [
      { label: 'My reports', to: '/dashboard/reports' },
      { label: 'Submit a report', to: '/reports/new' },
      { label: 'Notifications', to: '/dashboard/notifications' },
    ],
  },
  {
    key: 'residentReports',
    pattern: /^\/dashboard\/reports$/,
    path: '/dashboard/reports',
    title: 'My reports',
    access: 'resident',
    summary:
      'View and filter the reports you have submitted, check their statuses, open details, and edit reports that are still Submitted.',
    quickPrompts: ['Can I edit my report?', 'What do report statuses mean?', 'How do I see notifications?'],
    actions: [
      { label: 'Submit a report', to: '/reports/new' },
      { label: 'Resident dashboard', to: '/dashboard' },
    ],
  },
  {
    key: 'residentNotifications',
    pattern: /^\/dashboard\/notifications$/,
    path: '/dashboard/notifications',
    title: 'Notifications',
    access: 'resident',
    summary:
      'Review status updates, comments, and assignment notices for your reports. Switch between all and unread notifications and mark items as read.',
    quickPrompts: ['How do notifications work?', 'How do I track my reports?'],
    actions: [
      { label: 'My reports', to: '/dashboard/reports' },
      { label: 'Resident dashboard', to: '/dashboard' },
    ],
  },
  {
    key: 'residentProfile',
    pattern: /^\/dashboard\/profile$/,
    path: '/dashboard/profile',
    title: 'Resident profile',
    access: 'resident',
    summary: 'Update your resident profile details and change your password.',
    quickPrompts: ['How do I update my profile?', 'How do I change my password?'],
    actions: [{ label: 'Resident dashboard', to: '/dashboard' }],
  },
  {
    key: 'authorityOverview',
    pattern: /^\/authority$/,
    path: '/authority',
    title: 'Authority overview',
    access: 'authority',
    summary:
      'Your authority home summarizes reports assigned to your organization, their status distribution, and triage priorities.',
    quickPrompts: ['How do I triage the queue?', 'What status changes can I make?', 'How does AI triage work?'],
    actions: [
      { label: 'Report queue', to: '/authority/reports' },
      { label: 'Officer activity', to: '/authority/activity' },
    ],
  },
  {
    key: 'authorityQueue',
    pattern: /^\/authority\/reports$/,
    path: '/authority/reports',
    title: 'Report queue',
    access: 'authority',
    summary:
      'Search and filter reports assigned to your organization by status, category, and priority, then open a report for triage and status updates.',
    quickPrompts: ['How do I update a report status?', 'How do I upload resolution evidence?', 'How does AI triage work?'],
    actions: [
      { label: 'Authority overview', to: '/authority' },
      { label: 'Officer activity', to: '/authority/activity' },
    ],
  },
  {
    key: 'authorityReportDetail',
    pattern: /^\/authority\/reports\/[^/]+$/,
    path: '/authority/reports/:id',
    title: 'Authority report detail',
    access: 'authority',
    summary:
      'Open an assigned report to see details and triage summary, move it through allowed status transitions with a note, view AI suggestions, and upload resolution evidence.',
    quickPrompts: ['What status changes can I make?', 'How do I upload resolution evidence?', 'How does AI triage work?'],
    actions: [
      { label: 'Back to report queue', to: '/authority/reports' },
      { label: 'Officer activity', to: '/authority/activity' },
    ],
  },
  {
    key: 'authorityActivity',
    pattern: /^\/authority\/activity$/,
    path: '/authority/activity',
    title: 'Officer activity & audit log',
    access: 'authority',
    summary:
      'Review the status-transition audit feed for reports assigned to your organization.',
    quickPrompts: ['What status changes can I make?', 'How do I update a report status?'],
    actions: [
      { label: 'Report queue', to: '/authority/reports' },
      { label: 'Authority overview', to: '/authority' },
    ],
  },
  {
    key: 'authorityProfile',
    pattern: /^\/authority\/profile$/,
    path: '/authority/profile',
    title: 'Authority profile',
    access: 'authority',
    summary: 'Update your authority staff profile details and change your password.',
    quickPrompts: ['How do I update my profile?', 'How do I change my password?'],
    actions: [{ label: 'Authority overview', to: '/authority' }],
  },
  {
    key: 'adminOverview',
    pattern: /^\/admin$/,
    path: '/admin',
    title: 'Admin overview',
    access: 'admin',
    summary:
      'Platform admin home with totals for users, reports, pending and approved organizations, status summary, flags, analytics, and triage panels.',
    quickPrompts: ['How do I manage users?', 'How do I review flagged reports?', 'How do I manage categories?'],
    actions: [
      { label: 'Users', to: '/admin/users' },
      { label: 'Organizations', to: '/admin/organizations' },
      { label: 'Reports moderation', to: '/admin/reports' },
      { label: 'Categories', to: '/admin/categories' },
    ],
  },
  {
    key: 'adminUsers',
    pattern: /^\/admin\/users$/,
    path: '/admin/users',
    title: 'User management',
    access: 'admin',
    summary:
      'Search registered residents, authority staff, and administrators; view identity details; suspend or activate accounts; and manage roles while keeping at least one active administrator.',
    quickPrompts: ['How do I suspend or activate a user?', 'How do I manage categories?'],
    actions: [
      { label: 'Admin overview', to: '/admin' },
      { label: 'Organizations', to: '/admin/organizations' },
    ],
  },
  {
    key: 'adminOrganizations',
    pattern: /^\/admin\/organizations$/,
    path: '/admin/organizations',
    title: 'Organization management',
    access: 'admin',
    summary:
      'Review organization access requests and claim requests, approve or reject them, and view approved organizations.',
    quickPrompts: ['How do organizations get approved?', 'How do I manage users?'],
    actions: [
      { label: 'Admin overview', to: '/admin' },
      { label: 'Users', to: '/admin/users' },
    ],
  },
  {
    key: 'adminReports',
    pattern: /^\/admin\/reports$/,
    path: '/admin/reports',
    title: 'Reports moderation',
    access: 'admin',
    summary:
      'Review and moderate reports, view moderation flags, resolve or dismiss flags, hide or show reports, perform any status transition (including reopening Resolved or Rejected reports), and inspect AI suggestions.',
    quickPrompts: ['How do I review flagged reports?', 'What status changes can admins make?', 'How does AI triage work?'],
    actions: [
      { label: 'Admin overview', to: '/admin' },
      { label: 'User management', to: '/admin/users' },
    ],
  },
  {
    key: 'adminCategories',
    pattern: /^\/admin\/categories$/,
    path: '/admin/categories',
    title: 'Category management',
    access: 'admin',
    summary:
      'Add issue categories, edit their descriptions, lead agencies, and SLA hours, and activate or deactivate categories.',
    quickPrompts: ['How do I manage categories?', 'Which categories can residents report?'],
    actions: [{ label: 'Admin overview', to: '/admin' }],
  },
];

const NOT_FOUND_PAGE = {
  key: 'notFound',
  path: '/',
  title: 'Page not found',
  access: 'public',
  summary:
    'This address does not match a page in CivicTrace. Use the main navigation or ask the assistant to point you to reports, dashboards, or account pages.',
  quickPrompts: ['Where can I find reports?', 'How do I sign in?', 'What can you help me with?'],
  actions: [
    { label: 'Go to Home', to: '/' },
    { label: 'Explore reports', to: '/reports' },
  ],
};

const ROLE_GREETINGS = {
  [USER_ROLES.GUEST]:
    'Sign in or create a free resident account to submit reports, support issues, or comment; you can still explore public reports and read About CivicTrace.',
  [USER_ROLES.RESIDENT]:
    'From your resident workspace you can submit and edit reports, support issues, comment, and follow status updates.',
  [USER_ROLES.AUTHORITY]:
    'Your authority workspace lets you triage assigned reports, move them through allowed status changes, and upload resolution evidence.',
  [USER_ROLES.ADMIN]:
    'Your admin workspace lets you manage users, organizations, moderation flags, categories, and report statuses.',
};

const ROLE_PROMPTS = {
  [USER_ROLES.GUEST]: [
    'How do I report an issue?',
    'How do I create an account?',
    'What do report statuses mean?',
    'How do I contact support?',
  ],
  [USER_ROLES.RESIDENT]: [
    'How do I submit a report?',
    'Can I edit my report?',
    'How do I track my reports?',
    'How do I support a report?',
  ],
  [USER_ROLES.AUTHORITY]: [
    'How do I triage the queue?',
    'What status changes can I make?',
    'How do I upload resolution evidence?',
    'How does AI triage work?',
  ],
  [USER_ROLES.ADMIN]: [
    'How do I manage users?',
    'How do I review flagged reports?',
    'How do I manage categories?',
    'How do organizations get approved?',
  ],
};

const ROLE_ACTIONS = {
  [USER_ROLES.GUEST]: [
    { label: 'Explore reports', to: '/reports' },
    { label: 'Create an account', to: '/register' },
    { label: 'Sign in', to: '/login' },
  ],
  [USER_ROLES.RESIDENT]: [
    { label: 'Submit a report', to: '/reports/new' },
    { label: 'My reports', to: '/dashboard/reports' },
    { label: 'Resident dashboard', to: '/dashboard' },
  ],
  [USER_ROLES.AUTHORITY]: [
    { label: 'Report queue', to: '/authority/reports' },
    { label: 'Authority overview', to: '/authority' },
    { label: 'Officer activity', to: '/authority/activity' },
  ],
  [USER_ROLES.ADMIN]: [
    { label: 'Admin users', to: '/admin/users' },
    { label: 'Reports moderation', to: '/admin/reports' },
    { label: 'Organizations', to: '/admin/organizations' },
    { label: 'Categories', to: '/admin/categories' },
  ],
};

export function normalizeRole(role) {
  return ROLE_VALUES.includes(role) ? role : USER_ROLES.GUEST;
}

export function resolveRole(user) {
  if (!user || !ROLE_VALUES.includes(user.role)) return USER_ROLES.GUEST;
  return user.role;
}

export function normalizePath(pathname = '/') {
  const raw = String(pathname || '/').split(/[?#]/)[0] || '/';
  const withSlash = raw.startsWith('/') ? raw : `/${raw}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : '/';
}

export function getRouteRule(pathname) {
  const normalized = normalizePath(pathname);
  return ROUTES.find((route) => route.pattern.test(normalized)) || null;
}

export function canAccessPath(pathname, role = USER_ROLES.GUEST) {
  const route = getRouteRule(pathname);
  if (!route) return true;
  return ACCESS_ROLES[route.access].includes(normalizeRole(role));
}

export function getAccessRequirement(pathname) {
  const route = getRouteRule(pathname);
  if (!route || route.access === 'public') return '';
  return ACCESS_REQUIREMENT_TEXT[route.access] || 'the right account';
}

export function getPageContext(pathname) {
  const route = getRouteRule(pathname);
  const source = route || NOT_FOUND_PAGE;
  return {
    key: source.key,
    path: route ? source.path : '/',
    title: source.title,
    summary: source.summary,
    access: source.access,
    quickPrompts: [...source.quickPrompts],
    actions: source.actions.map((action) => ({ ...action })),
  };
}

export function gateActionsForRole(actions = [], role = USER_ROLES.GUEST) {
  const normalized = normalizeRole(role);
  const gated = [];
  const seen = new Set();
  const push = (action) => {
    if (!action || !action.to) return;
    if (seen.has(action.to)) return;
    seen.add(action.to);
    gated.push({ ...action });
  };

  for (const action of actions) {
    if (!action || !action.to) continue;
    if (canAccessPath(action.to, normalized)) {
      push(action);
    } else if (normalized === USER_ROLES.GUEST) {
      push({ label: 'Sign in to continue', to: '/login' });
    }
  }
  return gated;
}

export function getQuickPrompts({ role = USER_ROLES.GUEST, pathname = '/', limit = 4 } = {}) {
  const normalizedRole = normalizeRole(role);
  const page = getPageContext(pathname);
  const combined = [...page.quickPrompts, ...(ROLE_PROMPTS[normalizedRole] || [])];
  const seen = new Set();
  const prompts = [];
  for (const prompt of combined) {
    const key = prompt.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    prompts.push(prompt);
    if (prompts.length >= limit) break;
  }
  return prompts;
}

export function getSuggestedActions({ role = USER_ROLES.GUEST, pathname = '/' } = {}) {
  const normalizedRole = normalizeRole(role);
  const current = normalizePath(pathname);
  const page = getPageContext(pathname);
  const combined = [...(ROLE_ACTIONS[normalizedRole] || []), ...page.actions];
  return gateActionsForRole(combined, normalizedRole)
    .filter((action) => normalizePath(action.to) !== current)
    .slice(0, 4);
}

export function buildGreeting({ role = USER_ROLES.GUEST, currentUser = null, pathname = '/' } = {}) {
  const normalizedRole = currentUser ? resolveRole(currentUser) : normalizeRole(role);
  const name =
    currentUser?.name ||
    currentUser?.full_name ||
    currentUser?.first_name ||
    currentUser?.email ||
    '';
  const firstName = String(name).trim().split(/\s+/)[0].split('@')[0];
  const hello = firstName ? `Hi ${firstName}` : 'Hi there';
  const page = getPageContext(pathname);
  const pageLine =
    page.key === 'notFound'
      ? "I can help you find your way around CivicTrace."
      : `You're on the ${page.title} page.`;
  return `${hello} - I'm the ${ASSISTANT_NAME}. ${pageLine} ${ROLE_GREETINGS[normalizedRole]}`;
}

export function getWelcomeMessage({ role = USER_ROLES.GUEST, currentUser = null, pathname = '/' } = {}) {
  const normalizedRole = currentUser ? resolveRole(currentUser) : normalizeRole(role);
  return {
    text: buildGreeting({ role: normalizedRole, currentUser, pathname }),
    actions: getSuggestedActions({ role: normalizedRole, pathname }).slice(0, 3),
  };
}

export const ASSISTANT_KNOWLEDGE = {
  supportEmail: SUPPORT_EMAIL,
  assistantName: ASSISTANT_NAME,
  roleLabels: ROLE_LABELS,
  reportStatusHelp: REPORT_STATUS_HELP,
  flagReasonLabels: FLAG_REASON_LABELS,
};

const ROLE_WORKSPACES = {
  [USER_ROLES.RESIDENT]: { label: 'Resident dashboard', path: '/dashboard' },
  [USER_ROLES.AUTHORITY]: { label: 'Authority overview', path: '/authority' },
  [USER_ROLES.ADMIN]: { label: 'Admin overview', path: '/admin' },
};

const ROLE_PROFILE_PATHS = {
  [USER_ROLES.RESIDENT]: '/dashboard/profile',
  [USER_ROLES.AUTHORITY]: '/authority/profile',
  [USER_ROLES.ADMIN]: '/profile',
};

const CATEGORY_MATCHERS = [
  { id: 'roads', pattern: /\b(roads?|potholes?|carriageways?|road markings?)\b/i },
  { id: 'drainage', pattern: /\b(drainage|drains?|floods?|flooding|flooded|canals?|culverts?)\b/i },
  {
    id: 'electricity',
    pattern: /\b(street\s?lights?|electricity|power|transformers?|cables?|feeders?|outages?)\b/i,
  },
  { id: 'waste', pattern: /\b(waste|refuse|trash|garbage|dump(?:ing|site)?|collection points?)\b/i },
  { id: 'water', pattern: /\b(water|pipes?|standpipes?|mains|leaks?|leaking)\b/i },
  {
    id: 'facilities',
    pattern: /\b(facilit(?:y|ies)|schools?|hospitals?|health cent(?:re|er)|bus (?:stop|shelter)|parks?|public buildings?)\b/i,
  },
];

function findCategory(text) {
  const match = CATEGORY_MATCHERS.find((matcher) => matcher.pattern.test(text));
  if (!match) return null;
  return ISSUE_CATEGORIES.find((category) => category.id === match.id) || null;
}

function findStatus(text) {
  const lower = text.toLowerCase();
  return REPORT_STATUSES.find((status) => lower.includes(status.toLowerCase())) || null;
}

function formatCategoryLine(category) {
  return `- ${category.label} (${category.slaHours}-hour SLA): ${category.description} Lead agency: ${category.leadAgency}.`;
}

function cleanSearchTerm(raw) {
  let query = String(raw || '')
    .trim()
    .replace(/[?!.,;:]+$/g, '')
    .replace(/\s+please$/i, '')
    .replace(/^(?:the|a|an|any|some|all)\s+/i, '')
    .trim();
  if (!query) return null;
  const filler = /^(?:me|us|here|my area|our area|near me|around me|near here|around here)$/i;
  if (query.length < 2 || filler.test(query)) return null;
  return query;
}

/**
 * Extract a keyword search from natural requests such as
 * "show reports about flooding in Lagos". Returns null when the text is a
 * how-to question or has no search term.
 */
export function parseReportSearchQuery(input) {
  const text = String(input || '').trim().replace(/[?!.]+$/g, '').replace(/\s+/g, ' ');
  if (!text) return null;
  if (/^(?:how|what|where|when|why|who|can|could|should|would)\b/i.test(text)) {
    return null;
  }

  const patterns = [
    /\b(?:find|show|search(?:\s+for)?|look(?:ing)?\s+for|browse|open|see|list|view|get)\s+(?:me\s+)?(?:the\s+|any\s+|all\s+|some\s+)?(?:reports?|issues?|complaints?)\s+(?:about|on|for|with|in|near|around|mentioning|regarding|tagged|under|at)\s+(.+)$/i,
    /\b(?:(?:are|is) there|any)\s+(?:an?\s+|the\s+)?(?:reports?|issues?|complaints?)\s+(?:about|on|for|with|in|near|around|mentioning|regarding)\s+(.+)$/i,
    /\b(?:reports?|issues?|complaints?)\s+(?:about|on|regarding|mentioning)\s+(.+)$/i,
    /\b(?:search|find|look up)\s+(.+?)\s+(?:in\s+)?(?:reports?|issues?)$/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      const query = cleanSearchTerm(match[1]);
      if (query) return query;
    }
  }
  return null;
}

export function detectIntent(question, context = {}) {
  const text = String(question || '').trim();
  if (!text) return 'empty';
  const lower = text.toLowerCase();
  const role = normalizeRole(context.role);

  if (parseReportSearchQuery(text)) return 'report_search';
  if (/^(?:thanks|thank you|cheers|ok(?:ay)?,?\s*thanks?)\b/i.test(lower) && text.length <= 48) {
    return 'thanks';
  }
  if (/^(?:hi|hello|hey|howdy|good (?:morning|afternoon|evening))(?:\s+there)?[\s!.,]*$/i.test(text)) {
    return 'greeting';
  }
  if (
    /\b(?:where am i|what page (?:is this|am i on)|what can i do (?:here|on this page)|current page|this page)\b/i.test(
      lower
    )
  ) {
    return 'page_help';
  }
  if (
    /\b(?:what can you (?:do|help)|how can you help|who are you|what are you|what do you know|your capabilities)\b/i.test(
      lower
    ) ||
    /^help[\s!?.]*$/i.test(text)
  ) {
    return 'help';
  }
  if (/\b(privacy|ndpr|personal data|terms of service|public listing)\b/i.test(lower)) {
    return 'privacy';
  }
  if (
    /\b(?:contact|support email|email support|reach (?:you|support)|help desk|human support)\b/i.test(
      lower
    )
  ) {
    return 'contact';
  }
  if (
    /\b(?:onboard(?:ing)?|organization request|organisation request|claim (?:an? )?(?:organization|organisation)|authority (?:staff )?account|staff account|agency account|organization access|organisation access|request (?:an? )?(?:organization|organisation|agency)|register (?:my|an?) (?:organization|organisation|agency)|approve (?:an? )?(?:organization|organisation)|how do organizations get approved|get an authority)\b/i.test(
      lower
    )
  ) {
    return 'organization';
  }
  if (
    /\b(?:forgot|reset|change|update|recover|set)\b.{0,24}\bpassword\b|\bpassword\b.{0,24}\b(?:reset|forgot|change|recover|help)\b/i.test(
      lower
    )
  ) {
    return 'password';
  }
  if (
    /\b(?:sign in|log in|login|sign out|log out|logout|cannot sign in|can't sign in|unable to sign in)\b/i.test(
      lower
    )
  ) {
    return 'login';
  }
  if (
    /\b(?:register|sign up|signup|create (?:an? )?(?:free )?account|new account|join civic ?trace)\b/i.test(
      lower
    )
  ) {
    return 'register';
  }
  if (
    /\b(?:flag|moderation|moderate|inappropriate|abusive|misleading|spam|fake report|report (?:a |an )?(?:comment|post|content|abuse|user))\b/i.test(
      lower
    )
  ) {
    return 'flag';
  }
  if (
    /\b(?:support|upvote|corroborate|endorse|thumbs up)\b.{0,30}\b(?:report|issue)\b/i.test(
      lower
    ) ||
    /\bhow (?:do|can) i support\b/i.test(lower)
  ) {
    return 'support';
  }
  if (/\b(?:comment|comments|discuss|reply|respond|conversation|thread)\b/i.test(lower)) {
    return 'comments';
  }
  if (/\b(?:share|sharing|copy link|whatsapp|twitter|facebook|social media)\b/i.test(lower)) {
    return 'share';
  }
  if (/\b(?:notification|notifications|unread|mark as read|mark all|alerts?)\b/i.test(lower)) {
    return 'notifications';
  }
  if (/\b(?:photo|photos|photograph|image|images|picture|pictures|attach|upload|evidence|proof)\b/i.test(lower)) {
    if (
      /\b(?:evidence|resolution|closure|proof)\b/i.test(lower) ||
      (role === USER_ROLES.AUTHORITY && /\b(?:upload|photo|image)\b/i.test(lower))
    ) {
      return 'evidence';
    }
    return 'photos';
  }
  if (
    /\b(?:ai|artificial intelligence|suggestions?|triage (?:score|summary|panel)|priority score|auto[- ]?categor\w*|confidence)\b/i.test(
      lower
    )
  ) {
    return 'ai';
  }
  if (
    /\b(?:transition|transitions|status change|status changes|change\b.{0,25}\bstatus|update\b.{0,25}\bstatus|status\b.{0,15}\b(?:change|update|transition)|move (?:a |the )?report|reopen|resolution evidence|upload evidence|closure proof|close (?:a |the )?report|triage summary)\b/i.test(
      lower
    )
  ) {
    return 'status_transitions';
  }
  if (
    /\b(?:edit|change|update|modify|delete|remove|correct)\b.{0,30}\b(?:report|submission)\b/i.test(
      lower
    ) ||
    /\b(?:can i|how do i)\s+(?:edit|change|update|delete|remove)\s+(?:my\s+)?(?:report|submission)\b/i.test(
      lower
    )
  ) {
    return 'edit_report';
  }
  if (
    /\b(?:track|follow|monitor)\b.{0,30}\b(?:reports?|submissions?|issues?|progress|updates?|status)\b/i.test(
      lower
    ) ||
    /\b(?:my reports?|my submissions?|report history|submitted reports?)\b/i.test(lower) ||
    /\b(?:status|progress) of (?:my|a|the) reports?\b/i.test(lower)
  ) {
    return 'track';
  }
  if (
    /\b(?:report an issue|new report|submit (?:a )?report|file (?:a )?(?:report|complaint|issue)|create (?:a )?report|make (?:a )?report|how (?:do|can|to) (?:i )?report|reporting an issue|start a report|submit report)\b/i.test(
      lower
    ) ||
    (/\b(?:report|reporting)\b/i.test(lower) &&
      /\b(?:issue|problem|pothole|street|drain|flood|broken|damaged|illegal|dump|leak|light|infrastructure)\b/i.test(
        lower
      ))
  ) {
    return 'submit_report';
  }
  if (
    /\b(?:map pin|pin (?:the |my |a )?location|coordinates?|latitude|longitude|gps|state and lga|location description|pin report)\b/i.test(
      lower
    )
  ) {
    return 'location';
  }
  if (
    /\b(?:status|statuses|lifecycle|stages?|report state|what does .{0,32} mean)\b/i.test(lower) ||
    (findStatus(lower) && /\b(?:what|mean|means|explain|difference|happen|happens)\b/i.test(lower))
  ) {
    return 'statuses';
  }
  if (
    /\b(?:manage users|user management|suspend|block (?:a |the )?user|activate user|deactivate user|flagged reports?|moderation queue|manage categories|add (?:a )?category|edit categor\w*|categories page|admin (?:tools?|workspace|reports?|dashboard)|administrator)\b/i.test(
      lower
    ) ||
    (/\badmin\b/i.test(lower) && !/\b(?:organization|organisation)\b/i.test(lower))
  ) {
    return 'admin';
  }
  const category = findCategory(lower);
  if (
    /\b(?:categor(?:y|ies)|issue types?|supported issues?|sla|response time|how long|turnaround|service level|lead agency|which agency|who handles|what can i report)\b/i.test(
      lower
    ) ||
    (category &&
      /\b(?:reports?|issues?|fix|resolve|time|long|agency|handle|responsible|take)\b/i.test(lower))
  ) {
    return 'categories';
  }
  if (
    /\b(?:authority|queue|officer|staff workspace|assigned reports?|organization workspace|triage)\b/i.test(lower)
  ) {
    return 'authority';
  }
  if (
    /\b(?:explore|browse)\b/i.test(lower) ||
    /\b(?:search|filter|filters|sort|map|list|find|view|see|near me|nearby|around me)\b.{0,30}\b(?:reports?|issues?|map|list)\b/i.test(
      lower
    ) ||
    /\b(?:report map|map view|list view|list only|list & map|nearby reports?|reports? near)\b/i.test(lower)
  ) {
    return 'explore';
  }
  if (
    /\b(?:profile|account settings|update (?:my )?(?:name|details|state|lga)|change my name|email address|my account)\b/i.test(
      lower
    )
  ) {
    return 'profile';
  }
  if (
    /\b(?:about|what is civic ?trace|mission|how does (?:it|this|civic ?trace) work|what is this (?:site|app|platform)|how does the platform work)\b/i.test(
      lower
    )
  ) {
    return 'about';
  }
  if (
    /\b(?:dashboard|workspace|home page|go home|navigation|where can i find|where do i find|where is)\b/i.test(
      lower
    )
  ) {
    return 'navigation';
  }
  return 'fallback';
}

function profilePathForRole(role) {
  return ROLE_PROFILE_PATHS[role] || '/profile';
}

function workspaceForRole(role) {
  return ROLE_WORKSPACES[role] || null;
}

function buildAnswer(intent, text, { role, pathname }) {
  const page = getPageContext(pathname);

  switch (intent) {
    case 'empty':
      return {
        text: 'Ask me anything about using CivicTrace, or tap one of the suggested questions below.',
        actions: getSuggestedActions({ role, pathname }).slice(0, 3),
      };

    case 'greeting':
      return {
        text: `Hello! I'm the ${ASSISTANT_NAME}. I can explain CivicTrace pages, reporting, statuses, accounts, and role workspaces. What would you like help with?`,
        actions: getSuggestedActions({ role, pathname }).slice(0, 3),
      };

    case 'thanks':
      return {
        text: "You're welcome! Ask anytime if you need help navigating or using CivicTrace.",
        actions: [],
      };

    case 'help':
      return {
        text: [
          `I'm the ${ASSISTANT_NAME}. I answer from CivicTrace's pages and features only. You can ask me about:`,
          '- Submitting a report, photos, and map location',
          '- Report statuses, categories, and SLA targets',
          '- Searching, filtering, supporting, commenting on, sharing, and flagging reports',
          '- Accounts, sign-in, passwords, profiles, and roles',
          '- Organization onboarding for authority staff',
          '- The resident dashboard, authority queue, triage, and resolution evidence',
          '- Admin tools for users, organizations, moderation, and categories',
          `For anything I cannot answer, contact ${SUPPORT_EMAIL}.`,
        ].join('\n'),
        actions: getSuggestedActions({ role, pathname }).slice(0, 3),
      };

    case 'page_help': {
      const displayPath = normalizePath(pathname);
      const accessNote =
        page.key === 'notFound' || canAccessPath(displayPath, role)
          ? ''
          : ` Note: ${displayPath} requires ${getAccessRequirement(displayPath)}; you are currently using the ${ROLE_LABELS[role]} view.`;
      return {
        text: `You're on the ${page.title} page (${displayPath}). ${page.summary}${accessNote}`,
        actions: page.actions,
      };
    }

    case 'contact':
      return {
        text: `The CivicTrace support desk email is ${SUPPORT_EMAIL}. You can also find the contact section on the About page.`,
        actions: [
          { label: 'About & contact', to: '/about#contact' },
          { label: 'About CivicTrace', to: '/about' },
        ],
      };

    case 'privacy':
      return {
        text: 'CivicTrace follows NDPR-aligned privacy and terms practices: private resident contact information is never shown on public report listings, and only approved government agencies and platform administrators can access operational contact channels needed for verification and resolution follow-up. You can read the full Privacy & Terms section on the About page.',
        actions: [
          { label: 'Privacy & Terms', to: '/about#privacy' },
          { label: 'About CivicTrace', to: '/about' },
        ],
      };

    case 'organization': {
      if (role === USER_ROLES.ADMIN) {
        return {
          text: 'Open Organization management (/admin/organizations) to review organization access requests and claim requests, approve or reject them, and view approved organizations. Approved organizations are the ones authority staff can claim or belong to.',
          actions: [
            { label: 'Organization management', to: '/admin/organizations' },
            { label: 'Admin overview', to: '/admin' },
          ],
        };
      }
      const intro =
        role === USER_ROLES.GUEST
          ? 'Standard registration creates a resident account, not an authority account. To request authority access, sign in or create a resident account, then open Organization onboarding.'
          : 'Open Organization onboarding to submit an organization access request or request to claim an approved organization. You can track your requests on that page.';
      return {
        text: `${intro} Platform admins review organization requests and claims and approve or reject them. Once approved, authority staff can use the authority workspace at /authority.`,
        actions: [
          { label: 'Organization onboarding', to: '/onboarding/organization' },
          { label: 'Create an account', to: '/register' },
          ...(role === USER_ROLES.AUTHORITY
            ? [{ label: 'Authority overview', to: '/authority' }]
            : []),
        ],
      };
    }

    case 'password': {
      if (role === USER_ROLES.GUEST) {
        return {
          text: `If you are signed out, use Forgot password (/forgot-password) to request a reset link by email, then set a new password on the Reset password page. If the email does not arrive, check your spam folder or contact ${SUPPORT_EMAIL}.`,
          actions: [
            { label: 'Forgot password', to: '/forgot-password' },
            { label: 'Sign in', to: '/login' },
          ],
        };
      }
      return {
        text: `You are signed in. Open your profile page and use the Change password section to set a new password. Your role profile is at ${profilePathForRole(role)}; the account profile is at /profile. If you get locked out, sign out and use Forgot password.`,
        actions: [
          { label: 'Change password', to: profilePathForRole(role) },
          { label: 'Account profile', to: '/profile' },
        ],
      };
    }

    case 'login': {
      const workspace = workspaceForRole(role);
      if (role !== USER_ROLES.GUEST && workspace) {
        return {
          text: `You are already signed in as ${ROLE_LABELS[role]}. Open your ${workspace.label} at ${workspace.path}. To switch accounts, sign out from the navigation menu and sign in again at /login.`,
          actions: [
            { label: workspace.label, to: workspace.path },
            { label: 'Account profile', to: '/profile' },
          ],
        };
      }
      return {
        text: 'Sign in at /login with your email and password. After sign-in you are taken to the workspace for your role: residents to /dashboard, authority staff to /authority, and platform admins to /admin. If you forgot your password, use /forgot-password. If you do not have an account, registration at /register creates a resident account.',
        actions: [
          { label: 'Sign in', to: '/login' },
          { label: 'Create an account', to: '/register' },
          { label: 'Forgot password', to: '/forgot-password' },
        ],
      };
    }

    case 'register':
      return {
        text: 'Use Create account (/register) with your name, email, password, state, and LGA. Registration creates a resident account, which lets you submit and edit reports, support reports, comment, and receive notifications. Authority staff access is requested separately through Organization onboarding and must be approved by platform admins.',
        actions: [
          { label: 'Create an account', to: '/register' },
          { label: 'Sign in', to: '/login' },
          { label: 'Organization onboarding', to: '/onboarding/organization' },
        ],
      };

    case 'flag':
      return {
        text: `On a report's details page, open the flag option, choose a reason, and submit it. The flag reasons are: ${FLAG_REASON_LABELS.join('; ')}. You must be signed in, and you can flag a report once. Flagged reports are reviewed by platform admins, who can resolve or dismiss the flag and optionally hide the report.`,
        actions: page.key === 'reportDetails' ? [{ label: 'Explore reports', to: '/reports' }] : [{ label: 'Explore reports', to: '/reports' }, { label: 'Sign in', to: '/login' }],
      };

    case 'support':
      return {
        text: 'Open the report and use the support (thumbs up) button on its details page. Signed-in residents, authority staff, and admins can toggle support once per report, and the public supporter count updates. If you are signed out, you are prompted to sign in and can return to the report.',
        actions: [
          ...(page.key === 'reportDetails'
            ? [{ label: 'Report details', to: normalizePath(pathname) }]
            : [{ label: 'Explore reports', to: '/reports' }]),
          ...(role === USER_ROLES.GUEST ? [{ label: 'Sign in', to: '/login' }] : []),
        ],
      };

    case 'comments':
      return {
        text: 'Signed-in users can post comments on a report details page and read the comment thread there. Guests are asked to sign in first. Comments can be flagged for moderation if they break the site rules. Keep comments relevant and constructive.',
        actions: [
          { label: 'Explore reports', to: '/reports' },
          ...(role === USER_ROLES.GUEST ? [{ label: 'Sign in', to: '/login' }] : []),
        ],
      };

    case 'share':
      return {
        text: 'On the report details page, use the share buttons to share the report or copy its link.',
        actions: [{ label: 'Explore reports', to: '/reports' }],
      };

    case 'notifications': {
      if (role === USER_ROLES.RESIDENT) {
        return {
          text: 'Open Notifications in your resident workspace. It lists status updates, comments, and assignment notices for your reports. Switch between the All and Unread tabs, mark individual notifications as read, or mark all as read. The bell badge in the navigation shows your unread count.',
          actions: [
            { label: 'Open notifications', to: '/dashboard/notifications' },
            { label: 'My reports', to: '/dashboard/reports' },
          ],
        };
      }
      return {
        text: 'Notifications are part of the resident workspace and require a resident account. Sign in or create an account, then open /dashboard/notifications. Authority staff can instead follow assigned reports in the authority queue and activity feed.',
        actions: [
          { label: 'Notifications', to: '/dashboard/notifications' },
          { label: 'Create an account', to: '/register' },
          ...(role === USER_ROLES.GUEST ? [{ label: 'Sign in', to: '/login' }] : []),
        ],
      };
    }

    case 'track': {
      if (role === USER_ROLES.GUEST) {
        return {
          text: 'Tracking reports is for signed-in accounts. Residents open My reports (/dashboard/reports) to see their submissions and open each report for its full status timeline; Notifications (/dashboard/notifications) shows status changes and comments. Sign in at /login or create a resident account at /register.',
          actions: [
            { label: 'My reports', to: '/dashboard/reports' },
            { label: 'Open notifications', to: '/dashboard/notifications' },
            { label: 'Create an account', to: '/register' },
          ],
        };
      }
      if (role === USER_ROLES.RESIDENT) {
        return {
          text: 'Open My reports (/dashboard/reports) to filter and open your submissions. Each report details page shows its full status timeline, comments, and resolution evidence. Notifications (/dashboard/notifications) alerts you to status updates and new comments.',
          actions: [
            { label: 'My reports', to: '/dashboard/reports' },
            { label: 'Notifications', to: '/dashboard/notifications' },
            { label: 'Resident dashboard', to: '/dashboard' },
          ],
        };
      }
      if (role === USER_ROLES.AUTHORITY) {
        return {
          text: 'Authority staff follow assigned reports in the Report queue (/authority/reports), open a report for its triage summary and status management, and review the status-change audit feed on Officer activity (/authority/activity).',
          actions: [
            { label: 'Report queue', to: '/authority/reports' },
            { label: 'Officer activity', to: '/authority/activity' },
            { label: 'Authority overview', to: '/authority' },
          ],
        };
      }
      return {
        text: 'Platform admins can follow reports across the platform in Reports moderation (/admin/reports), filter and inspect flags, and review analytics and triage summaries on the Admin overview (/admin).',
        actions: [
          { label: 'Reports moderation', to: '/admin/reports' },
          { label: 'Admin overview', to: '/admin' },
        ],
      };
    }

    case 'edit_report': {
      if (role === USER_ROLES.RESIDENT) {
        return {
          text: `Only the resident who submitted a report can edit it, and only while its status is still Submitted. Open My reports (/dashboard/reports) and choose edit, or go to /reports/:id/edit. Once the report moves to Under Review or another status, editing is disabled. There is no delete option in the app; if a report needs to be withdrawn after review starts, contact ${SUPPORT_EMAIL}.`,
          actions: [
            { label: 'My reports', to: '/dashboard/reports' },
            { label: 'Submit a report', to: '/reports/new' },
          ],
        };
      }
      if (role === USER_ROLES.AUTHORITY) {
        return {
          text: 'Authority staff do not edit resident report fields. Open the assigned report from Report queue (/authority/reports) to update its status with a note, request information, or add resolution evidence after it is Resolved.',
          actions: [{ label: 'Report queue', to: '/authority/reports' }],
        };
      }
      if (role === USER_ROLES.ADMIN) {
        return {
          text: 'Admins do not edit resident report fields, but Reports moderation (/admin/reports) lets you change report status, review flags, and hide or show reports.',
          actions: [{ label: 'Reports moderation', to: '/admin/reports' }],
        };
      }
      return {
        text: `Editing is only available to the resident who owns the report, and only while its status is still Submitted (at /reports/:id/edit). Sign in with your resident account to see your reports. If the report is already under review, contact ${SUPPORT_EMAIL}.`,
        actions: [
          { label: 'Sign in', to: '/login' },
          { label: 'Create an account', to: '/register' },
        ],
      };
    }

    case 'submit_report': {
      if (role === USER_ROLES.RESIDENT) {
        return {
          text: 'Open Submit a report (/reports/new). Provide a title, category, description, state, LGA, and a street/location description; you can also pin the location on the map or enter latitude and longitude. You can attach up to 4 optional photos (JPEG, PNG, or WebP, max 5 MB each), which are resized, compressed, and centred before upload. After submitting, the report starts in Submitted status and appears in My reports (/dashboard/reports).',
          actions: [
            { label: 'Submit a report', to: '/reports/new' },
            { label: 'My reports', to: '/dashboard/reports' },
            { label: 'Explore reports', to: '/reports' },
          ],
        };
      }
      if (role === USER_ROLES.GUEST) {
        return {
          text: 'Submitting a report requires a signed-in resident account. Sign in at /login or create a free account at /register; registration creates a resident account. After signing in, open /reports/new and provide a title, category, description, state, LGA, street/location description, and optional map pin, coordinates, and up to 4 photos.',
          actions: [
            { label: 'Submit a report', to: '/reports/new' },
            { label: 'Create an account', to: '/register' },
            { label: 'Sign in', to: '/login' },
          ],
        };
      }
      if (role === USER_ROLES.AUTHORITY) {
        return {
          text: 'Only resident accounts can submit public reports. As authority staff, you can review and update reports assigned to your organization in Report queue (/authority/reports).',
          actions: [
            { label: 'Report queue', to: '/authority/reports' },
            { label: 'Authority overview', to: '/authority' },
          ],
        };
      }
      return {
        text: 'Only resident accounts submit public reports. As a platform admin, you can review all reports and change statuses in Reports moderation (/admin/reports).',
        actions: [{ label: 'Reports moderation', to: '/admin/reports' }],
      };
    }

    case 'photos':
      return {
        text: 'A report can include up to 4 optional photos in JPEG, PNG, or WebP format, each up to 5 MB. Photos are resized, compressed, and centred to your chosen framing before upload. If a photo fails validation or upload, the report can still be submitted without it.',
        actions: [
          { label: 'Submit a report', to: '/reports/new' },
          { label: 'Create an account', to: '/register' },
        ],
      };

    case 'evidence': {
      if (role === USER_ROLES.AUTHORITY || role === USER_ROLES.ADMIN) {
        const queuePath = role === USER_ROLES.ADMIN ? '/admin/reports' : '/authority/reports';
        const queueLabel = role === USER_ROLES.ADMIN ? 'Reports moderation' : 'Report queue';
        return {
          text: 'Resolution evidence can be uploaded on the report detail page only after the report is marked Resolved. Choose a closure photo (JPEG, PNG, or WebP, max 5 MB; resized automatically), add an optional caption up to 255 characters, and publish it. Up to 4 resolution evidence photos are allowed per report, and published evidence appears on the public resolution timeline.',
          actions: [{ label: queueLabel, to: queuePath }],
        };
      }
      return {
        text: 'Resolution evidence is uploaded by authority staff after a report is marked Resolved. Residents and visitors can view published evidence on the report details page and its resolution timeline.',
        actions: [{ label: 'Explore reports', to: '/reports' }],
      };
    }

    case 'status_transitions': {
      if (role === USER_ROLES.AUTHORITY) {
        return {
          text: [
            'Authority status transitions in your workspace:',
            '- Submitted -> Under Review, Needs Information, or Rejected',
            '- Under Review -> Accepted, Needs Information, or Rejected',
            '- Accepted -> In Progress',
            '- In Progress -> Resolved',
            '- Needs Information -> Under Review or Rejected',
            'A reason is required for Needs Information and Rejected (255 characters max). Authority staff cannot transition Resolved or Rejected reports. Resolution evidence can be uploaded only after a report is Resolved.',
          ].join('\n'),
          actions: [
            { label: 'Report queue', to: '/authority/reports' },
            { label: 'Authority overview', to: '/authority' },
          ],
        };
      }
      if (role === USER_ROLES.ADMIN) {
        return {
          text: [
            'Platform admins can perform every report status transition from Reports moderation (/admin/reports), including the authority transitions:',
            '- Submitted -> Under Review, Needs Information, Rejected, or Accepted',
            '- Under Review -> Accepted, Needs Information, or Rejected',
            '- Accepted -> In Progress',
            '- In Progress -> Resolved',
            '- Needs Information -> Under Review or Rejected',
            'Admins can also reopen Resolved or Rejected reports to Under Review. A reason is required for Needs Information and Rejected.',
          ].join('\n'),
          actions: [{ label: 'Reports moderation', to: '/admin/reports' }],
        };
      }
      return {
        text: `Report status changes are handled by authority staff for assigned reports and by platform admins for all reports. Residents cannot change statuses; you can edit a report only while it is Submitted, add comments, and respond when an authority requests more information.${role === USER_ROLES.GUEST ? ' Sign in with the appropriate account to use those workspaces.' : ''}`,
        actions: [
          { label: 'Explore reports', to: '/reports' },
          { label: 'Sign in', to: '/login' },
        ],
      };
    }

    case 'statuses': {
      const matchedStatus = findStatus(text);
      if (matchedStatus) {
        return {
          text: `${matchedStatus}: ${REPORT_STATUS_HELP[matchedStatus]}\n\nCivicTrace uses seven statuses: ${REPORT_STATUSES.join(', ')}.`,
          actions: [{ label: 'Explore reports', to: '/reports' }],
        };
      }
      return {
        text: [
          'CivicTrace uses seven report statuses:',
          ...REPORT_STATUSES.map((status) => `- ${status}: ${REPORT_STATUS_HELP[status]}`),
        ].join('\n'),
        actions: [{ label: 'Explore reports', to: '/reports' }],
      };
    }

    case 'categories': {
      const matched = findCategory(text);
      if (matched) {
        const others = ISSUE_CATEGORIES.filter((category) => category.id !== matched.id)
          .map((category) => `- ${category.label} (${category.slaHours}h)`)
          .join('\n');
        return {
          text: `Here are the details for ${matched.label}:\n${formatCategoryLine(matched)}\n\nOther categories and SLA targets:\n${others}`,
          actions: [
            { label: 'Submit a report', to: '/reports/new' },
            { label: 'Explore reports', to: '/reports' },
          ],
        };
      }
      return {
        text: `CivicTrace issue categories and SLA targets:\n${ISSUE_CATEGORIES.map(formatCategoryLine).join('\n')}\nResidents choose one of these categories when submitting a report. Platform admins can add, edit, or deactivate categories in Category management.`,
        actions: [
          { label: 'Submit a report', to: '/reports/new' },
          { label: 'About CivicTrace', to: '/about' },
          { label: 'Explore reports', to: '/reports' },
        ],
      };
    }

    case 'location':
      return {
        text: 'When submitting a report, select the state and LGA and enter a street or location description (for example, landmarks or road names). You can also pin the exact spot on the map or type latitude and longitude. The map centers on the selected state to help you place the pin.',
        actions: [
          { label: 'Submit a report', to: '/reports/new' },
          { label: 'Explore reports', to: '/reports' },
        ],
      };

    case 'ai': {
      if (role === USER_ROLES.AUTHORITY || role === USER_ROLES.ADMIN) {
        const path = role === USER_ROLES.ADMIN ? '/admin/reports' : '/authority/reports';
        const label = role === USER_ROLES.ADMIN ? 'Reports moderation' : 'Report queue';
        return {
          text: 'Triage and AI suggestions are advisory only. Report pages show a deterministic triage summary (priority band, contributing factors, and possible duplicate clusters) and AI suggestions for category or priority. A human must review and explicitly apply any suggested change; suggestions never change a report automatically.',
          actions: [{ label, to: path }],
        };
      }
      return {
        text: 'Triage summaries and AI suggestions appear only in the authority and admin workspaces. They are advisory decision support: authority staff and admins review them and explicitly apply any change. You need an authority staff or admin account to use these workspaces.',
        actions: [
          { label: 'Explore reports', to: '/reports' },
          { label: 'Sign in', to: '/login' },
        ],
      };
    }

    case 'authority': {
      if (role === USER_ROLES.AUTHORITY) {
        return {
          text: 'Your authority workspace includes: Overview (/authority) with assigned-report summaries; Report queue (/authority/reports) to search and filter assigned reports; report detail pages for triage summaries, AI suggestions, allowed status transitions, and resolution evidence; Officer activity (/authority/activity) for the status-change audit feed; and Authority profile (/authority/profile) for your details and password.',
          actions: [
            { label: 'Report queue', to: '/authority/reports' },
            { label: 'Authority overview', to: '/authority' },
            { label: 'Officer activity', to: '/authority/activity' },
          ],
        };
      }
      return {
        text: `The authority workspace requires an authority staff account. Organization access is requested through Organization onboarding and approved by platform admins.${role === USER_ROLES.RESIDENT ? ' Your resident workspace at /dashboard remains available for submitting and tracking reports.' : ' You can still explore public reports without an account.'}`,
        actions: [
          { label: 'Organization onboarding', to: '/onboarding/organization' },
          ...(role === USER_ROLES.RESIDENT
            ? [{ label: 'Resident dashboard', to: '/dashboard' }]
            : [
                { label: 'Sign in', to: '/login' },
                { label: 'Create an account', to: '/register' },
              ]),
          { label: 'Explore reports', to: '/reports' },
        ],
      };
    }

    case 'admin': {
      if (role === USER_ROLES.ADMIN) {
        return {
          text: 'Admin tools: Overview (/admin) for totals, analytics, and triage panels; User management (/admin/users) to search users, view identity details, suspend or activate accounts, and manage roles; Organization management (/admin/organizations) to approve or reject organization requests and claims; Reports moderation (/admin/reports) to review flags, hide or show reports, change statuses, and inspect AI suggestions; and Category management (/admin/categories) to add, edit, or deactivate categories, lead agencies, and SLA hours.',
          actions: [
            { label: 'User management', to: '/admin/users' },
            { label: 'Organizations', to: '/admin/organizations' },
            { label: 'Reports moderation', to: '/admin/reports' },
            { label: 'Categories', to: '/admin/categories' },
          ],
        };
      }
      return {
        text: `Admin tools require a platform administrator account.${role === USER_ROLES.AUTHORITY ? ' Your authority workspace at /authority is available for assigned reports.' : role === USER_ROLES.RESIDENT ? ' Your resident workspace at /dashboard is available for submitting and tracking reports.' : ' Sign in with an admin account to use them.'}`,
        actions: [
          ...(role === USER_ROLES.GUEST
            ? [
                { label: 'Sign in', to: '/login' },
                { label: 'Create an account', to: '/register' },
              ]
            : []),
          ...(role === USER_ROLES.RESIDENT
            ? [{ label: 'Resident dashboard', to: '/dashboard' }]
            : []),
          ...(role === USER_ROLES.AUTHORITY
            ? [{ label: 'Authority overview', to: '/authority' }]
            : []),
          { label: 'Explore reports', to: '/reports' },
        ],
      };
    }

    case 'explore':
      return {
        text: 'Open Explore reports (/reports). Search by title, reference ID, street, or LGA; narrow results with category, status, state, and LGA filters; choose a sort order; and switch between List & Map, List only, and Map only views. Use the reset control to clear all filters. You can also ask me to search, for example: "show reports about flooding in Lagos".',
        actions: [{ label: 'Explore reports', to: '/reports' }],
      };

    case 'profile': {
      if (role === USER_ROLES.GUEST) {
        return {
          text: 'Sign in to update your profile. Residents and authority staff can update their name, state, and LGA and change their password from their role profile page; admins use the account profile at /profile. Email and role are read-only.',
          actions: [
            { label: 'Sign in', to: '/login' },
            { label: 'Create an account', to: '/register' },
          ],
        };
      }
      const path = profilePathForRole(role);
      return {
        text: `Open your profile at ${path} to update your name, state, and LGA. Email and role are read-only. You can also change your password from the Change password section. The general account profile is at /profile.`,
        actions:
          role === USER_ROLES.ADMIN
            ? [{ label: 'Open profile', to: path }]
            : [
                { label: 'Open profile', to: path },
                { label: 'Account profile', to: '/profile' },
              ],
      };
    }

    case 'navigation': {
      const workspace = workspaceForRole(role);
      return {
        text: `Public pages: Home (/), Explore reports (/reports), and About (/about).${workspace ? ` Your ${workspace.label} is at ${workspace.path}.` : ' Sign in to open your role workspace: residents go to /dashboard, authority staff to /authority, and admins to /admin.'} You can also use the navigation menu at the top of the page or ask me where a feature lives.`,
        actions: getSuggestedActions({ role, pathname }).slice(0, 4),
      };
    }

    case 'about':
      return {
        text: 'CivicTrace is a Nigeria-focused civic technology platform for reporting public infrastructure issues transparently and following them from submission to documented resolution. It supports six issue categories, a seven-stage report lifecycle, public report exploration with list and map views, resident tracking, authority triage and resolution evidence, and admin moderation. Read more on the About page.',
        actions: [
          { label: 'About CivicTrace', to: '/about' },
          { label: 'Explore reports', to: '/reports' },
        ],
      };

    case 'report_search': {
      const query = parseReportSearchQuery(text);
      if (!query) {
        return {
          text: 'Open Explore reports to search public reports by title, reference ID, street, or LGA.',
          actions: [{ label: 'Explore reports', to: '/reports' }],
        };
      }
      return {
        text: `I can open Explore reports with a search for "${query}". Search covers report titles, reference IDs, descriptions, streets, LGAs, and states; you can then refine with category, status, state, and LGA filters.`,
        actions: [
          { label: `Search reports for "${query}"`, to: `/reports?q=${encodeURIComponent(query)}` },
          { label: 'Explore reports', to: '/reports' },
        ],
      };
    }

    default:
      return {
        text: `I answer from CivicTrace's site content and features, and I could not match that question. Try asking about submitting a report, report statuses, categories and SLAs, tracking or supporting reports, accounts, authority triage, or admin tools. For account-specific help, contact ${SUPPORT_EMAIL}.`,
        actions: [
          ...getSuggestedActions({ role, pathname }).slice(0, 3),
          { label: 'About CivicTrace', to: '/about' },
        ],
      };
  }
}

export function answerQuestion(question, context = {}) {
  const role = context.currentUser ? resolveRole(context.currentUser) : normalizeRole(context.role);
  const pathname = context.pathname || '/';
  const text = String(question || '').trim();
  const intent = detectIntent(text, { role, pathname });
  const response = buildAnswer(intent, text, { role, pathname });
  return {
    intent,
    text: response.text,
    actions: gateActionsForRole(response.actions || [], role),
  };
}

