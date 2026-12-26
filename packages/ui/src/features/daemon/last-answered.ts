import { formatClock } from '@/lib/format-clock';

/** "today at 9:05", "yesterday at 18:40", or "Dec 22 at 9:05" before that. */
export function dayAndTime(at: number, now: number): string {
  const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(now) - midnight(at)) / 86_400_000);
  const day =
    days === 0
      ? 'today'
      : days === 1
        ? 'yesterday'
        : new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${day} at ${formatClock(at)}`;
}
