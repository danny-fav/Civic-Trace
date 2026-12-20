/**
 * Category helpers shared by admin category management and the dashboard
 * quick-add panel.
 */

export function slugifyCategoryName(name) {
  const raw = typeof name === 'string' ? name : '';
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

/**
 * Validate category form fields. Returns an error string, or '' when valid.
 */
export function validateCategoryInput({ name, description, slaHours }) {
  const cleanName = (name || '').trim();
  const cleanDescription = (description || '').trim();
  const sla = Number(slaHours);

  if (cleanName.length < 3) {
    return 'Enter a category name of at least 3 characters.';
  }
  if (!slugifyCategoryName(cleanName)) {
    return 'Category name must include letters or numbers.';
  }
  if (cleanDescription.length < 10) {
    return 'Enter a brief scope description (at least 10 characters).';
  }
  if (!Number.isInteger(sla) || sla < 6 || sla > 720) {
    return 'SLA must be an integer between 6 and 720 hours.';
  }
  return '';
}

/**
 * Build the POST /categories/ payload from form fields.
 */
export function buildCategoryCreatePayload({
  name,
  description,
  slaHours,
  leadAgency,
}) {
  return {
    name: (name || '').trim(),
    slug: slugifyCategoryName(name),
    description: (description || '').trim(),
    sla_hours: Number(slaHours),
    is_active: true,
    lead_agency: (leadAgency || '').trim(),
  };
}

/**
 * Extract a readable category error message from an API error object.
 */
export function categoryErrorMessage(err, fallback = 'Unable to save category.') {
  const status = err?.status;
  if (status === 400 && err?.data && typeof err.data === 'object') {
    const messages = Object.values(err.data)
      .flat()
      .filter((item) => typeof item === 'string' && item.trim());
    if (messages.length > 0) return messages.join(' ');
  }
  if (status === 403) return 'Platform administrator role required.';
  if (status === 404) return 'This category could not be found.';
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 409) {
    return 'A category with a similar name or slug already exists.';
  }
  return err?.message || fallback;
}
