/**
 * Display helpers for the platform-admin user management page.
 *
 * Accounts created through Django admin / createsuperuser (or legacy data)
 * may have blank name/state/lga profile fields. Platform administrators can
 * still identify them by email, which the admin-only API returns.
 */

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function userDisplayName(user) {
  const name = cleanText(user?.name);
  if (name) return name;
  const email = cleanText(user?.email);
  if (email) return email;
  if (user?.id != null) return `User #${user.id}`;
  return 'Unnamed user';
}

export function userSecondaryInfo(user) {
  const name = cleanText(user?.name);
  const email = cleanText(user?.email);
  if (name && email) return email;
  if (email) return 'No name provided';
  if (name) return 'No email on file';
  return 'No profile details provided';
}

export function userJurisdictionLabel(user) {
  const lga = cleanText(user?.lga);
  const state = cleanText(user?.state);
  const parts = [lga, state].filter(Boolean);
  return parts.length ? parts.join(', ') : 'Not provided';
}
