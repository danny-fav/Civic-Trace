import { AlertTriangle, CheckCircle2, Clock, MinusCircle } from 'lucide-react';
import {
  formatSlaDueDate,
  getSlaIndicator,
} from '../utils/sla.js';

const STATE_STYLES = {
  'on-track':
    'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800',
  'at-risk':
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
  overdue:
    'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800',
  met:
    'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800',
  breached:
    'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800',
  closed:
    'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600',
};

const STATE_ICONS = {
  'on-track': Clock,
  'at-risk': AlertTriangle,
  overdue: AlertTriangle,
  met: CheckCircle2,
  breached: AlertTriangle,
  closed: MinusCircle,
};

/**
 * SLA status badge for a report. Uses the report's category SLA window and
 * creation timestamp to show on-track / at-risk / overdue (or resolution
 * outcome) state. Renders nothing when no SLA window is available.
 */
export function SlaBadge({ report, now, size = 'sm', className = '' }) {
  const indicator = getSlaIndicator(report, now);
  if (!indicator) return null;

  const Icon = STATE_ICONS[indicator.state] || Clock;
  const styles = STATE_STYLES[indicator.state] || STATE_STYLES.closed;
  const sizeClasses =
    size === 'md'
      ? 'px-2.5 py-1 text-xs gap-1.5'
      : 'px-2 py-0.5 text-[11px] gap-1';
  const iconClasses = size === 'md' ? 'w-3.5 h-3.5' : 'w-3 h-3';
  const dueLabel = formatSlaDueDate(indicator.dueAt);

  return (
    <span
      title={`${indicator.slaHours}h response target${dueLabel ? ` · Due ${dueLabel}` : ''}`}
      aria-label={`SLA status: ${indicator.label}`}
      className={`inline-flex items-center rounded border font-semibold whitespace-nowrap ${sizeClasses} ${styles} ${className}`}
    >
      <Icon className={iconClasses} aria-hidden="true" />
      <span>{indicator.label}</span>
    </span>
  );
}
