/** The schedule patterns the picker offers, and the conversions between its three modes. */
import type { SchedulePattern } from '../contract';
import { summarizeTrigger } from '../domain/trigger-summary';

export type ScheduleMode = 'preset' | 'custom' | 'once';
export type RecurringPattern = Extract<SchedulePattern, { type: 'daily' | 'weekdays' | 'weekly' }>;

const DEFAULT_TIME = '09:00';
export const DEFAULT_PRESET: SchedulePattern = { type: 'daily', at: DEFAULT_TIME };

export const SCHEDULE_PRESETS: SchedulePattern[] = [
  DEFAULT_PRESET,
  { type: 'daily', at: '21:00' },
  { type: 'weekdays', at: '06:00' },
  { type: 'weekdays', at: DEFAULT_TIME },
  { type: 'weekly', days: [1], at: DEFAULT_TIME },
  { type: 'every_n_hours', n: 4 },
  { type: 'every_n_hours', n: 6 },
  { type: 'every_n_hours', n: 12 },
];

export function labelFor(pattern: SchedulePattern): string {
  return summarizeTrigger({ id: '_', kind: 'schedule', schedule: pattern, onMissed: 'skip' });
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Stable identity for a pattern — the preset select's value, each option's
 * React key, and its testid. Derived from the pattern's own fields, never from
 * `labelFor`: rendered prose is a translation and a wording change away from
 * silently rekeying every option.
 */
export function patternId(pattern: SchedulePattern): string {
  switch (pattern.type) {
    case 'every_n_hours':
      return `every-${pattern.n}-hours`;
    case 'weekly':
      return slug(`weekly-${pattern.days.join('-')}-${pattern.at}`);
    case 'once':
      return slug(`once-${pattern.at}`);
    case 'daily':
    case 'weekdays':
      return slug(`${pattern.type}-${pattern.at}`);
  }
}

export function toCustom(pattern: SchedulePattern): RecurringPattern {
  switch (pattern.type) {
    case 'daily':
    case 'weekdays':
    case 'weekly':
      return pattern;
    case 'every_n_hours':
      return { type: 'daily', at: DEFAULT_TIME };
    case 'once':
      return { type: 'daily', at: pattern.at.split('T')[1] || DEFAULT_TIME };
  }
}

export function deriveMode(pattern: SchedulePattern): ScheduleMode {
  if (pattern.type === 'once') return 'once';
  // The custom editor can't express every-N-hours; the preset select carries
  // even a non-curated N as its own option.
  if (pattern.type === 'every_n_hours') return 'preset';
  return SCHEDULE_PRESETS.some((p) => patternId(p) === patternId(pattern)) ? 'preset' : 'custom';
}

/** The start of the next hour in the `datetime-local` format a one-off is saved in. */
export function nextFullHour(now = new Date()): string {
  const next = new Date(now);
  next.setHours(next.getHours() + 1, 0, 0, 0);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}T${pad(next.getHours())}:00`;
}
