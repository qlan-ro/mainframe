/** When runs happened and when they come, in words. */
import { formatRelativeTime } from '@/features/sessions/view-model/relative-time';
import { formatClock } from '@/lib/format-clock';

const DAY_MS = 86_400_000;

/** Calendar days from `now` to `at`. Rounded, because a day around a clock change is not 24 hours. */
function daysUntil(at: number, now: number): number {
  const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
  return Math.round((midnight(at) - midnight(now)) / DAY_MS);
}

/** "Wed" while that can only mean this coming week, "Jan 14" after that. */
function formatDay(at: number, now: number): string {
  const near = Math.abs(daysUntil(at, now)) <= 6;
  return new Date(at).toLocaleDateString([], near ? { weekday: 'short' } : { month: 'short', day: 'numeric' });
}

/** How long ago today, with a clock time for anything older. */
export function formatRunMoment(at: number, now: number): string {
  const relative = formatRelativeTime(at, now);
  if (daysUntil(at, now) === 0) return relative === 'just now' ? relative : `${relative} ago`;
  return `${relative === 'Yest' ? 'yesterday' : relative} ${formatClock(at)}`;
}

export const formatNextRun = (at: number, now: number) => `${formatDay(at, now)} ${formatClock(at)}`;

/** "today at 9:00", "yesterday at 9:00", "Mon at 9:00". */
export function formatPastMoment(at: number, now: number): string {
  const days = daysUntil(at, now);
  return `${days === 0 ? 'today' : days === -1 ? 'yesterday' : formatDay(at, now)} at ${formatClock(at)}`;
}

/** "today at 9:00", "tomorrow at 9:00", "on Friday, December 18 at 9:00". */
export function formatFirstRun(at: number, now: number): string {
  const days = daysUntil(at, now);
  const date = new Date(at).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  return `${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `on ${date}`} at ${formatClock(at)}`;
}

/** "Next run tomorrow at 9:00", and for a run every few hours the one after it. */
export function describeNextRuns([first, second]: number[], now: number): string {
  if (first === undefined) return '';
  const days = daysUntil(first, now);
  const day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : formatDay(first, now);
  const next = `Next run ${day} at ${formatClock(first)}`;
  return second === undefined ? next : `${next}, then ${formatClock(second)}`;
}

/** A saved `HH:MM` as a clock time. */
export function formatTimeOfDay(at: string): string {
  const date = new Date(`2000-01-01T${at}`);
  return Number.isNaN(date.getTime()) ? at : formatClock(date);
}

/** A saved local date as "Sat, Aug 1", with its year when that isn't this one. */
export function formatDate(day: string): string {
  const date = new Date(`${day}T00:00`);
  if (Number.isNaN(date.getTime())) return day;
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year });
}

export const CLOCK = { time: formatTimeOfDay, date: formatDate };
