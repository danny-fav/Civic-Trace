import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterAndSortReports,
  validateReportForm,
  validateLoginForm,
  validateRegisterForm,
  validatePasswordResetRequestForm,
  validatePasswordResetConfirmForm,
  validateChangePasswordForm,
  validateProgressUpdate,
  computeResidentStats,
  computeAuthorityStats,
  generateReportRef,
  resolvePostLoginPath,
  buildExploreSearchUrl,
} from './reportLogic.js';

const sampleReports = [
  {
    id: '1',
    reference: 'CT-2024-8821',
    title: 'Collapsed drainage culvert on Admiralty Way',
    description: 'Stagnant runoff across two lanes causing gridlock.',
    category: 'Drainage and flooding',
    status: 'In Progress',
    state: 'Lagos State',
    lga: 'Eti-Osa',
    location: 'Admiralty Way, Lekki Phase 1',
    supporters: 284,
    priority: 'High',
    reporterId: 'u-resident',
    assignedAgencyId: 'org-lspwc',
    createdAt: '2024-10-10T07:45:00Z',
  },
  {
    id: '2',
    reference: 'CT-2024-8819',
    title: 'Deep potholes along Herbert Macaulay Way',
    description: 'Roadbed damaged near Montgomery junction.',
    category: 'Roads and potholes',
    status: 'Under Review',
    state: 'Lagos State',
    lga: 'Lagos Mainland',
    location: 'Herbert Macaulay Way, Yaba',
    supporters: 142,
    priority: 'Medium',
    reporterId: 'u-resident',
    assignedAgencyId: 'org-lspwc',
    createdAt: '2024-10-14T10:00:00Z',
  },
  {
    id: '3',
    reference: 'CT-2024-8790',
    title: 'Refuse dump cleared at Bodija Market',
    description: 'Sanitation intervention completed.',
    category: 'Waste management',
    status: 'Resolved',
    state: 'Oyo State',
    lga: 'Ibadan North',
    location: 'Bodija Market Entrance',
    supporters: 310,
    priority: 'Normal',
    reporterId: 'u-other',
    assignedAgencyId: 'org-oyowma',
    createdAt: '2024-10-01T12:00:00Z',
  },
];

test('filterAndSortReports filters by keyword, category, status, state and sorts properly', () => {
  const byQuery = filterAndSortReports(sampleReports, { query: 'Admiralty' });
  assert.equal(byQuery.length, 1);
  assert.equal(byQuery[0].reference, 'CT-2024-8821');

  const byStateAndStatus = filterAndSortReports(sampleReports, {
    state: 'Lagos State',
    status: 'Under Review',
  });
  assert.equal(byStateAndStatus.length, 1);
  assert.equal(byStateAndStatus[0].id, '2');

  const sortedBySupport = filterAndSortReports(sampleReports, { sortBy: 'supported' });
  assert.equal(sortedBySupport[0].id, '3');
  assert.equal(sortedBySupport[1].id, '1');
});

test('validateReportForm catches empty fields and accepts valid input', () => {
  const invalid = validateReportForm({
    title: 'Short',
    category: '',
    description: 'Too short',
    state: '',
    lga: '',
    location: 'Yaba',
  });
  assert.equal(invalid.isValid, false);
  assert.ok(invalid.errors.title);
  assert.ok(invalid.errors.category);
  assert.ok(invalid.errors.description);
  assert.ok(invalid.errors.state);
  assert.ok(invalid.errors.lga);
  assert.ok(invalid.errors.location);

  const valid = validateReportForm({
    title: 'Broken transformer feeder on Bode Thomas Street',
    category: 'Streetlights and electricity infrastructure',
    description: 'Feeder pole tilted and sparking after rainstorm, affecting four residential blocks.',
    state: 'Lagos State',
    lga: 'Surulere',
    location: 'Bode Thomas Street by Adeniran Ogunsanya',
  });
  assert.equal(valid.isValid, true);
  assert.deepEqual(valid.errors, {});
});

test('validateLoginForm and validateRegisterForm validate credentials', () => {
  assert.equal(validateLoginForm({ email: 'bad', password: '123' }).isValid, false);
  assert.equal(validateLoginForm({ email: 'amina@civictrace.ng', password: 'password123' }).isValid, true);

  const mismatch = validateRegisterForm({
    fullName: 'Amina Bello',
    email: 'amina@civictrace.ng',
    password: 'password123',
    confirmPassword: 'different',
    acceptTerms: true,
  });
  assert.equal(mismatch.isValid, false);
  assert.ok(mismatch.errors.confirmPassword);
});

test('validateProgressUpdate requires explanation on Reject and evidence on Resolved', () => {
  const rejectNoReason = validateProgressUpdate({
    nextStatus: 'Rejected',
    note: 'No',
    hasResolutionEvidence: false,
    currentStatus: 'Under Review',
  });
  assert.equal(rejectNoReason.isValid, false);
  assert.ok(rejectNoReason.errors.note);

  const resolveNoPhoto = validateProgressUpdate({
    nextStatus: 'Resolved',
    note: 'Repairs finished.',
    hasResolutionEvidence: false,
    currentStatus: 'In Progress',
  });
  assert.equal(resolveNoPhoto.isValid, false);
  assert.ok(resolveNoPhoto.errors.evidence);

  const resolveWithPhoto = validateProgressUpdate({
    nextStatus: 'Resolved',
    note: 'Asphalt resurfaced and drainage cleared.',
    hasResolutionEvidence: true,
    currentStatus: 'In Progress',
  });
  assert.equal(resolveWithPhoto.isValid, true);
});

test('computeResidentStats and computeAuthorityStats aggregate counts accurately', () => {
  const resStats = computeResidentStats(sampleReports, 'u-resident');
  assert.equal(resStats.total, 2);
  assert.equal(resStats.underReview, 1);
  assert.equal(resStats.inProgress, 1);
  assert.equal(resStats.resolved, 0);
  assert.equal(resStats.totalSupporters, 426);

  const authStats = computeAuthorityStats(sampleReports, 'org-lspwc');
  assert.equal(authStats.totalAssigned, 2);
  assert.equal(authStats.awaitingReview, 1);
  assert.equal(authStats.inProgress, 1);
});

test('generateReportRef returns formatted reference code', () => {
  const ref = generateReportRef(12);
  assert.match(ref, /^CT-\d{4}-8913$/);
});

test('resolvePostLoginPath accepts a valid internal report path', () => {
  assert.equal(
    resolvePostLoginPath({ pathname: '/reports/123', search: '', hash: '' }),
    '/reports/123',
  );
  // A plain string path is also accepted.
  assert.equal(resolvePostLoginPath('/reports/123'), '/reports/123');
});

test('resolvePostLoginPath preserves query string and hash', () => {
  assert.equal(
    resolvePostLoginPath({
      pathname: '/reports/123',
      search: '?tab=photos',
      hash: '#evidence',
    }),
    '/reports/123?tab=photos#evidence',
  );
});

test('resolvePostLoginPath returns null when no return location exists', () => {
  assert.equal(resolvePostLoginPath(undefined), null);
  assert.equal(resolvePostLoginPath(null), null);
  assert.equal(resolvePostLoginPath(''), null);
  assert.equal(resolvePostLoginPath({}), null);
});

test('resolvePostLoginPath rejects external and absolute URLs', () => {
  assert.equal(resolvePostLoginPath('https://evil.example.com'), null);
  assert.equal(resolvePostLoginPath('http://evil.example.com/reports/1'), null);
  assert.equal(resolvePostLoginPath('javascript:alert(1)'), null);
  assert.equal(
    resolvePostLoginPath({ pathname: 'https://evil.example.com', search: '', hash: '' }),
    null,
  );
});

test('resolvePostLoginPath rejects protocol-relative destinations', () => {
  assert.equal(resolvePostLoginPath('//evil.example.com'), null);
  assert.equal(resolvePostLoginPath('//evil.example.com/path'), null);
  // Backslash-normalized protocol-relative form.
  assert.equal(resolvePostLoginPath('/\\evil.example.com'), null);
  assert.equal(
    resolvePostLoginPath({ pathname: '//evil.example.com', search: '', hash: '' }),
    null,
  );
});

test('resolvePostLoginPath rejects non-string, non-object destinations', () => {
  assert.equal(resolvePostLoginPath(42), null);
  assert.equal(resolvePostLoginPath(true), null);
});

test('buildExploreSearchUrl passes the category slug (not the label) and keyword', () => {
  // Category only — the value is the backend slug.
  assert.equal(buildExploreSearchUrl('', 'roads'), '/reports?category=roads');
  // Keyword + category slug.
  assert.equal(buildExploreSearchUrl('pothole', 'roads'), '/reports?q=pothole&category=roads');
  // Keyword only.
  assert.equal(buildExploreSearchUrl('pothole', ''), '/reports?q=pothole');
  // Neither — plain reports route.
  assert.equal(buildExploreSearchUrl('', ''), '/reports');
  // Trims the keyword and never sends a display label like "Roads and potholes".
  assert.equal(
    buildExploreSearchUrl('  drainage  ', 'drainage'),
    '/reports?q=drainage&category=drainage',
  );
  assert.ok(!buildExploreSearchUrl('', 'roads').includes('Roads'));
});

test('validateRegisterForm validates state and LGA against supported Nigerian jurisdictions', () => {
  const base = {
    fullName: 'Amina Bello',
    email: 'amina@civictrace.ng',
    password: 'password123',
    confirmPassword: 'password123',
    acceptTerms: true,
    state: 'Lagos State',
    lga: 'Ikeja',
  };
  assert.equal(validateRegisterForm(base).isValid, true);

  const missingState = validateRegisterForm({ ...base, state: '', lga: '' });
  assert.equal(missingState.isValid, false);
  assert.ok(missingState.errors.state);
  assert.ok(missingState.errors.lga);

  const unsupportedState = validateRegisterForm({ ...base, state: 'Atlantis' });
  assert.equal(unsupportedState.isValid, false);
  assert.ok(unsupportedState.errors.state);

  const wrongLga = validateRegisterForm({ ...base, lga: 'Port Harcourt' });
  assert.equal(wrongLga.isValid, false);
  assert.ok(wrongLga.errors.lga);

  const validFct = validateRegisterForm({
    ...base,
    state: 'FCT Abuja',
    lga: 'Bwari',
  });
  assert.equal(validFct.isValid, true);
});

test('password reset request validation requires a valid email', () => {
  assert.equal(validatePasswordResetRequestForm({ email: 'bad' }).isValid, false);
  assert.ok(validatePasswordResetRequestForm({ email: 'bad' }).errors.email);
  assert.equal(
    validatePasswordResetRequestForm({ email: 'amina@civictrace.ng' }).isValid,
    true
  );
});

test('password reset confirm validation checks length and match', () => {
  assert.equal(
    validatePasswordResetConfirmForm({
      password: 'short',
      confirmPassword: 'short',
    }).isValid,
    false
  );
  assert.equal(
    validatePasswordResetConfirmForm({
      password: 'NewSecurePass456!',
      confirmPassword: 'Different456!',
    }).isValid,
    false
  );
  assert.equal(
    validatePasswordResetConfirmForm({
      password: 'NewSecurePass456!',
      confirmPassword: 'NewSecurePass456!',
    }).isValid,
    true
  );
});

test('change password validation requires current password, new length, match, and difference', () => {
  assert.equal(
    validateChangePasswordForm({
      currentPassword: '',
      newPassword: 'NewSecurePass456!',
      newPasswordConfirm: 'NewSecurePass456!',
    }).isValid,
    false
  );
  assert.equal(
    validateChangePasswordForm({
      currentPassword: 'OldSecurePass123!',
      newPassword: 'OldSecurePass123!',
      newPasswordConfirm: 'OldSecurePass123!',
    }).isValid,
    false
  );
  assert.equal(
    validateChangePasswordForm({
      currentPassword: 'OldSecurePass123!',
      newPassword: 'NewSecurePass456!',
      newPasswordConfirm: 'OtherPass456!',
    }).isValid,
    false
  );
  assert.equal(
    validateChangePasswordForm({
      currentPassword: 'OldSecurePass123!',
      newPassword: 'NewSecurePass456!',
      newPasswordConfirm: 'NewSecurePass456!',
    }).isValid,
    true
  );
});
