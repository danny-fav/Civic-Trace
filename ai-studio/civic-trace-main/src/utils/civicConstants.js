export const ISSUE_CATEGORIES = [
  {
    id: 'roads',
    label: 'Roads and potholes',
    shortLabel: 'Roads & potholes',
    description: 'Potholes, washed-out carriageways, damaged culverts, and road markings.',
    slaHours: 48,
    active: true,
    leadAgency: 'Lagos State Public Works Corporation (LSPWC) / FERMA',
  },
  {
    id: 'drainage',
    label: 'Drainage and flooding',
    shortLabel: 'Drainage & flooding',
    description: 'Blocked storm drains, collapsed culverts, flash flooding, and canal silting.',
    slaHours: 36,
    active: true,
    leadAgency: 'Ministry of Environment & Drainage Services',
  },
  {
    id: 'electricity',
    label: 'Streetlights and electricity infrastructure',
    shortLabel: 'Streetlights & electricity',
    description: 'Non-functioning streetlighting, exposed feeder cables, and damaged transformers.',
    slaHours: 24,
    active: true,
    leadAgency: 'State Electricity Board / Regional DISCO',
  },
  {
    id: 'waste',
    label: 'Waste management',
    shortLabel: 'Waste management',
    description: 'Overflowing collection points, uncollected refuse, and illegal dumping corridors.',
    slaHours: 24,
    active: true,
    leadAgency: 'LAWMA / AEPB / State Waste Management Authority',
  },
  {
    id: 'water',
    label: 'Water supply',
    shortLabel: 'Water supply',
    description: 'Ruptured water mains, leaking public standpipes, and municipal supply disruptions.',
    slaHours: 48,
    active: true,
    leadAgency: 'State Water Corporation',
  },
  {
    id: 'facilities',
    label: 'Public facilities',
    shortLabel: 'Public facilities',
    description: 'Primary health centres, public school perimeters, bus shelters, and civic parks.',
    slaHours: 72,
    active: true,
    leadAgency: 'Local Government Works & Public Assets Directorate',
  },
];

export const REPORT_STATUSES = [
  'Submitted',
  'Under Review',
  'Needs Information',
  'Accepted',
  'In Progress',
  'Resolved',
  'Rejected',
];

/**
 * Moderation flag reasons. The `value` fields must exactly match the
 * backend ReportFlag.reason choices (see REPORT_FLAG_REASON_CHOICES in
 * core/models.py). `label` is the user-facing text.
 */
export const REPORT_FLAG_REASONS = [
  { value: 'inappropriate', label: 'Inappropriate content' },
  { value: 'spam', label: 'Spam' },
  { value: 'misleading', label: 'Misleading information' },
  { value: 'abusive', label: 'Abusive or harmful content' },
  { value: 'duplicate', label: 'Duplicate report' },
];

export const STATUS_STYLES = {
  Submitted: {
    dot: 'bg-slate-500 dark:bg-slate-400',
    badge:
      'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600',
    bar: 'bg-slate-500 dark:bg-slate-400',
  },
  'Under Review': {
    dot: 'bg-blue-600 dark:bg-blue-400',
    badge:
      'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800',
    bar: 'bg-blue-600 dark:bg-blue-400',
  },
  'Needs Information': {
    dot: 'bg-amber-600 dark:bg-amber-400',
    badge:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
    bar: 'bg-amber-600 dark:bg-amber-400',
  },
  Accepted: {
    dot: 'bg-emerald-700 dark:bg-emerald-400',
    badge:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800',
    bar: 'bg-emerald-600 dark:bg-emerald-400',
  },
  'In Progress': {
    dot: 'bg-violet-600 dark:bg-violet-400',
    badge:
      'bg-violet-50 text-violet-800 border-violet-200 dark:bg-violet-950/60 dark:text-violet-200 dark:border-violet-800',
    bar: 'bg-violet-600 dark:bg-violet-400',
  },
  Resolved: {
    dot: 'bg-emerald-700 dark:bg-emerald-400',
    badge:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800',
    bar: 'bg-emerald-600 dark:bg-emerald-400',
  },
  Rejected: {
    dot: 'bg-red-600 dark:bg-red-400',
    badge:
      'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-200 dark:border-red-800',
    bar: 'bg-red-600 dark:bg-red-400',
  },
};

export const NIGERIAN_STATES = [
  {
    name: 'Lagos State',
    lgas: ['Ikeja', 'Eti-Osa', 'Lagos Mainland', 'Surulere', 'Alimosho', 'Kosofe'],
    center: { lat: 6.5244, lng: 3.3792 },
  },
  {
    name: 'FCT Abuja',
    lgas: ['Abuja Municipal (AMAC)', 'Bwari', 'Gwagwalada', 'Kuje'],
    center: { lat: 9.0765, lng: 7.3986 },
  },
  {
    name: 'Oyo State',
    lgas: ['Ibadan North', 'Ibadan South-West', 'Ibadan North-East', 'Egbeda'],
    center: { lat: 7.3775, lng: 3.947 },
  },
  {
    name: 'Rivers State',
    lgas: ['Port Harcourt', 'Obio-Akpor', 'Eleme', 'Ikwerre'],
    center: { lat: 4.8156, lng: 7.0498 },
  },
  {
    name: 'Kano State',
    lgas: ['Kano Municipal', 'Fagge', 'Nassarawa', 'Tarauni'],
    center: { lat: 12.0022, lng: 8.592 },
  },
  {
    name: 'Kaduna State',
    lgas: ['Kaduna North', 'Kaduna South', 'Chikun', 'Zaria'],
    center: { lat: 10.5105, lng: 7.4165 },
  },
];

export const USER_ROLES = {
  GUEST: 'guest',
  RESIDENT: 'resident',
  AUTHORITY: 'authority',
  ADMIN: 'admin',
};
