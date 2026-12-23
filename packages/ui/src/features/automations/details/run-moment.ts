/** When a run happened: how long ago today, with a clock time for anything older. */
import { formatRelativeTime } from '@/features/sessions/view-model/relative-time';

const isSameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

export function formatRunMoment(at: number, now: number): string {
  const relative = formatRelativeTime(at, now);
  if (isSameDay(at, now)) return relative === 'just now' ? relative : `${relative} ago`;
  const clock = new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `${relative === 'Yest' ? 'yesterday' : relative}, ${clock}`;
}
