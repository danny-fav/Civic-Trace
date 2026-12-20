/**
 * SLA calculation helpers.
 *
 * Each category defines an SLA response window in hours (`Category.sla_hours`).
 * Report responses expose it as `category_sla_hours`, mapped to `slaHours`.
 * The deadline is derived from the report's `createdAt` timestamp.
 */

export const HOUR_MS = 60 * 60 * 1000;
const AT_RISK_FRACTION = 0.25;

/**
 * Format a duration in milliseconds into a compact human label.
 * Examples: "45m", "6h", "2d 4h", "3d".
 */
export function formatSlaDuration(ms) {
  const absMs = Math.abs(Number(ms) || 0);
  const totalMinutes = Math.round(absMs / 60000);
  if (totalMinutes < 60) {
    return `${Math.max(1, totalMinutes)}m`;
  }
  const totalHours = Math.floor(totalMinutes / 60);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  return `${totalHours}h`;
}

function parseDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Compute the SLA indicator for a report.
 *
 * Returns null when the report has no usable SLA window (missing/invalid
 * `slaHours` or `createdAt`). Otherwise returns:
 *   {
 *     state: 'on-track' | 'at-risk' | 'overdue' | 'met' | 'breached' | 'closed',
 *     slaHours,
 *     dueAt,             // ISO deadline string
 *     hoursRemaining,    // rounded hours until (or past) deadline
 *     label,             // full display label
 *     shortLabel,        // compact status label
 *   }
 */
export function getSlaIndicator(report, now = new Date()) {
  if (!report || report.slaHours == null) return null;
  const slaHours = Number(report.slaHours);
  if (!Number.isFinite(slaHours) || slaHours <= 0) return null;

  const created = parseDate(report.createdAt);
  if (!created) return null;

  const nowDate = parseDate(now);
  if (!nowDate) return null;

  const totalMs = slaHours * HOUR_MS;
  const dueAt = new Date(created.getTime() + totalMs);
  const status = report.status;

  if (status === 'Resolved' || status === 'Rejected') {
    // Prefer the recorded transition timestamp for the closing status; fall
    // back to updatedAt (then now) when history is unavailable.
    const history = Array.isArray(report.statusHistory)
      ? report.statusHistory
      : [];
    const closingEntry = [...history]
      .reverse()
      .find((entry) => entry.newStatus === status && entry.changedAt);
    const closedAt =
      parseDate(closingEntry?.changedAt) ||
      parseDate(report.updatedAt) ||
      nowDate;
    const remainingMs = dueAt.getTime() - closedAt.getTime();
    if (status === 'Rejected') {
      return {
        state: 'closed',
        slaHours,
        dueAt: dueAt.toISOString(),
        hoursRemaining: Math.round(remainingMs / HOUR_MS),
        label: 'Closed',
        shortLabel: 'Closed',
      };
    }
    const met = remainingMs >= 0;
    return {
      state: met ? 'met' : 'breached',
      slaHours,
      dueAt: dueAt.toISOString(),
      hoursRemaining: Math.round(remainingMs / HOUR_MS),
      label: met
        ? `Resolved within ${slaHours}h SLA`
        : `Resolved ${formatSlaDuration(remainingMs)} past SLA`,
      shortLabel: met ? 'SLA met' : 'SLA breached',
    };
  }

  const remainingMs = dueAt.getTime() - nowDate.getTime();
  if (remainingMs < 0) {
    return {
      state: 'overdue',
      slaHours,
      dueAt: dueAt.toISOString(),
      hoursRemaining: Math.round(remainingMs / HOUR_MS),
      label: `Overdue by ${formatSlaDuration(remainingMs)}`,
      shortLabel: 'Overdue',
    };
  }

  const atRisk = remainingMs <= totalMs * AT_RISK_FRACTION;
  return {
    state: atRisk ? 'at-risk' : 'on-track',
    slaHours,
    dueAt: dueAt.toISOString(),
    hoursRemaining: Math.round(remainingMs / HOUR_MS),
    label: `${atRisk ? 'Due soon' : 'Due'} in ${formatSlaDuration(remainingMs)}`,
    shortLabel: atRisk ? 'At risk' : 'On track',
  };
}

/**
 * Format the SLA deadline for display (e.g. "20 Dec 2026, 10:30").
 */
export function formatSlaDueDate(isoString) {
  const date = parseDate(isoString);
  if (!date) return '';
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
