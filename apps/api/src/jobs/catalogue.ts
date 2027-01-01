import { CronTime } from 'cron';
import { ApiError } from '../common/api-error';
import type { AppConfig } from '../config';

export const TIME_ZONE = 'Asia/Karachi';
// SRS 5.4. The additional month-end close freezes R6 values before the annual R33 close.
export const schedules = {
  'low-stock': '0 8 * * 1-5',
  'warranty-ending': '5 8 * * *',
  'license-renewals': '10 8 * * *',
  'loan-ladder': '15 8 * * 1-5',
  'approval-reminders': '0 9 * * 1-5',
  'delegation-window': '0 0 * * *',
  'employee-events': '30 0 * * *',
  'clearance-reminders': '0 9 * * 1-5',
  'maintenance-schedules': '0 7 * * *',
  'license-unused-report': '0 9 1 * *',
  'reservation-expiry': '0 8 * * 1-5',
  'anonymise-leavers': '0 2 1 * *',
  'token-cleanup': '0 3 * * *',
  'stock-count-reminder': '0 8 * * 1-5',
  'consistency-check': '45 3 * * *',
  'notification-purge': '15 3 * * *',
  'backup-check': '30 3 * * *',
  'audit-verify': '0 3 * * *',
  'audit-purge': '0 4 2 1 *',
  'contract-expiry': '20 8 * * *',
  'import-cleanup': '20 3 * * *',
  'license-reclaim': '45 8 * * *',
  'daily-digest': '30 8 * * 1-5',
  'ticket-auto-close': '30 7 * * *',
  'admin-change-expiry': '0 * * * *',
  'year-end-snapshot': '55 23 30 6 *',
  'monthly-depreciation': '50 23 28-31 * *',
} as const;

export type JobName = keyof typeof schedules;
export const names = Object.keys(schedules) as JobName[];
const realTimeOnly = new Set<JobName>(['anonymise-leavers', 'audit-purge', 'notification-purge', 'token-cleanup', 'import-cleanup', 'loan-ladder']);
export function jobName(raw: string): JobName {
  if (!Object.hasOwn(schedules, raw)) throw ApiError.notFound('Job');
  return raw as JobName;
}

/** The period closes can be run for a past period end: they are built from the recorded history of each asset, not from today's register. */
export const backDatedCloses = new Set<JobName>(['monthly-depreciation', 'year-end-snapshot']);

export function allowAsOf(name: JobName, config: Pick<AppConfig, 'nodeEnv' | 'demoMode'>) {
  return backDatedCloses.has(name) || (!realTimeOnly.has(name) && (config.nodeEnv === 'development' || config.nodeEnv === 'test' || (config.demoMode && config.nodeEnv !== 'production')));
}

export function validateAsOf(name: JobName, config: Pick<AppConfig, 'nodeEnv' | 'demoMode'>, value?: string) {
  if (value === undefined) return;
  if (!allowAsOf(name, config)) throw new ApiError('ENV_NOT_ALLOWED', 'This job must use the current date');
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)
    throw ApiError.validation([{ field: 'asOf', message: 'Enter a valid date (YYYY-MM-DD)' }]);
}

export function monthEnd(day: string) {
  return new Date(Date.parse(day) + 86400000).getUTCDate() === 1;
}
export function nextRun(name: JobName, now: Date) {
  const cron = new CronTime(schedules[name], TIME_ZONE);
  let next = cron.getNextDateFrom(now, TIME_ZONE);
  while (name === 'monthly-depreciation' && next.plus({ days: 1 }).day !== 1) next = cron.getNextDateFrom(next, TIME_ZONE);
  return next.toJSDate();
}
