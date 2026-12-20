/**
 * Analytics formatting and normalization helpers.
 *
 * The backend returns a stable analytics payload for both admin and
 * authority scopes; these helpers keep rendering deterministic and resilient
 * when fields are missing or zero.
 */

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** Format an hour duration from the analytics payload, e.g. "18h" / "2d 4h". */
export function formatHoursCompact(hours) {
  if (hours == null) return '—';
  const value = Number(hours);
  if (!Number.isFinite(value) || value < 0) return '—';
  if (value < 1) {
    return `${Math.max(1, Math.round(value * 60))}m`;
  }
  if (value < 24) {
    return `${Math.round(value)}h`;
  }
  const totalHours = Math.round(value);
  const days = Math.floor(totalHours / 24);
  const remaining = totalHours % 24;
  return remaining > 0 ? `${days}d ${remaining}h` : `${days}d`;
}

/** Format a numeric percentage value, e.g. 40 -> "40%" / null -> "—". */
export function formatPercent(value, digits = 0) {
  if (value == null) return '—';
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '—';
  return `${numeric.toFixed(digits)}%`;
}

/** Format a count for display without throwing on non-numeric input. */
export function formatCount(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return '0';
  return numeric.toLocaleString('en-US');
}

/** "2026-12" -> "Dec 2026" (fallback returns the original string). */
export function formatMonthLabel(monthKey) {
  if (typeof monthKey !== 'string') return '';
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey;
  const monthIndex = Number(match[2]) - 1;
  if (monthIndex < 0 || monthIndex > 11) return monthKey;
  return `${MONTH_NAMES[monthIndex]} ${match[1]}`;
}

const ZERO_SLA = {
  met: 0,
  breached: 0,
  overdue: 0,
  at_risk: 0,
  on_track: 0,
  closed: 0,
  untracked: 0,
  tracked: 0,
  breach_total: 0,
  met_rate: null,
};

/**
 * Normalize an analytics payload into a predictable shape the dashboard can
 * render even if older/newer responders omit a field.
 */
export function normalizeAnalytics(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const totalsRaw = data.totals && typeof data.totals === 'object' ? data.totals : {};
  const slaRaw = data.sla && typeof data.sla === 'object' ? data.sla : {};
  const resolutionRaw =
    data.resolution_time && typeof data.resolution_time === 'object'
      ? data.resolution_time
      : {};
  const hotspotsRaw =
    data.hotspots && typeof data.hotspots === 'object' ? data.hotspots : {};

  const safeNumber = (value, fallback = 0) => {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : fallback;
  };

  const totals = {
    total: safeNumber(totalsRaw.total),
    open: safeNumber(totalsRaw.open),
    resolved: safeNumber(totalsRaw.resolved),
    rejected: safeNumber(totalsRaw.rejected),
    resolution_rate: Number.isFinite(Number(totalsRaw.resolution_rate))
      ? Number(totalsRaw.resolution_rate)
      : 0,
    total_supporters: safeNumber(totalsRaw.total_supporters),
  };

  const sla = {
    ...ZERO_SLA,
    met: safeNumber(slaRaw.met),
    breached: safeNumber(slaRaw.breached),
    overdue: safeNumber(slaRaw.overdue),
    at_risk: safeNumber(slaRaw.at_risk),
    on_track: safeNumber(slaRaw.on_track),
    closed: safeNumber(slaRaw.closed),
    untracked: safeNumber(slaRaw.untracked),
    tracked: safeNumber(slaRaw.tracked),
    breach_total: safeNumber(
      slaRaw.breach_total,
      safeNumber(slaRaw.breached) + safeNumber(slaRaw.overdue)
    ),
    met_rate:
      slaRaw.met_rate == null || !Number.isFinite(Number(slaRaw.met_rate))
        ? null
        : Number(slaRaw.met_rate),
  };

  const trends = (Array.isArray(data.trends) ? data.trends : []).map((item) => ({
    month: typeof item?.month === 'string' ? item.month : '',
    label: formatMonthLabel(item?.month),
    created: safeNumber(item?.created),
    resolved: safeNumber(item?.resolved),
  }));

  const states = (Array.isArray(hotspotsRaw.states) ? hotspotsRaw.states : []).map(
    (item) => ({
      state: item?.state || 'Unspecified',
      count: safeNumber(item?.count),
      open: safeNumber(item?.open),
      resolved: safeNumber(item?.resolved),
    })
  );

  const lgas = (Array.isArray(hotspotsRaw.lgas) ? hotspotsRaw.lgas : []).map(
    (item) => ({
      state: item?.state || '',
      lga: item?.lga || 'Unspecified',
      count: safeNumber(item?.count),
      open: safeNumber(item?.open),
      resolved: safeNumber(item?.resolved),
    })
  );

  const categoryCounts = (
    Array.isArray(data.category_counts) ? data.category_counts : []
  ).map((item) => ({
    category: item?.category || 'Uncategorised',
    slug: item?.slug || '',
    count: safeNumber(item?.count),
    resolved: safeNumber(item?.resolved),
    open: safeNumber(item?.open),
    average_hours:
      item?.average_hours == null || !Number.isFinite(Number(item.average_hours))
        ? null
        : Number(item.average_hours),
  }));

  return {
    generated_at: typeof data.generated_at === 'string' ? data.generated_at : '',
    scope: typeof data.scope === 'string' ? data.scope : '',
    organization:
      data.organization && typeof data.organization === 'object'
        ? {
            id: data.organization.id ?? null,
            name: data.organization.name || '',
            code: data.organization.code || '',
          }
        : null,
    totals,
    status_counts: (Array.isArray(data.status_counts) ? data.status_counts : []).map(
      (item) => ({
        status: item?.status || '',
        count: safeNumber(item?.count),
      })
    ),
    category_counts: categoryCounts,
    resolution_time: {
      resolved_count: safeNumber(resolutionRaw.resolved_count),
      average_hours:
        resolutionRaw.average_hours == null ||
        !Number.isFinite(Number(resolutionRaw.average_hours))
          ? null
          : Number(resolutionRaw.average_hours),
      median_hours:
        resolutionRaw.median_hours == null ||
        !Number.isFinite(Number(resolutionRaw.median_hours))
          ? null
          : Number(resolutionRaw.median_hours),
    },
    sla,
    trends,
    hotspots: { states, lgas },
  };
}

/**
 * Compute height percentages for grouped monthly trend bars.
 * Returns `[{ month, label, created, resolved, createdPct, resolvedPct, peak }]`
 * where the tallest value across both series maps to 100%.
 */
export function buildTrendBars(trends = []) {
  const list = Array.isArray(trends) ? trends : [];
  const peak = list.reduce(
    (max, item) => Math.max(max, Number(item?.created) || 0, Number(item?.resolved) || 0),
    0
  );
  const denominator = peak > 0 ? peak : 1;
  return list.map((item) => {
    const created = Number(item?.created) || 0;
    const resolved = Number(item?.resolved) || 0;
    return {
      month: item?.month || '',
      label: item?.label || formatMonthLabel(item?.month),
      created,
      resolved,
      peak,
      createdPct: created > 0 ? Math.max(6, Math.round((created / denominator) * 100)) : 0,
      resolvedPct:
        resolved > 0 ? Math.max(6, Math.round((resolved / denominator) * 100)) : 0,
    };
  });
}

/** Extract a safe attachment filename from a Content-Disposition header. */
export function extractFilenameFromDisposition(headerValue, fallback = 'civictrace-reports.csv') {
  if (typeof headerValue !== 'string') return fallback;
  const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(headerValue);
  if (encoded?.[1]) {
    try {
      return decodeURIComponent(encoded[1].trim().replace(/^"|"$/g, ''));
    } catch {
      // fall through to the plain filename match
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(headerValue);
  if (plain?.[1]) {
    const name = plain[1].trim().replace(/[\\/:*?"<>|]/g, '_');
    return name || fallback;
  }
  return fallback;
}
