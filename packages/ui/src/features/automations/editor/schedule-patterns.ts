import type { SchedulePattern } from '../contract';
export const frequencies = [
  ['daily', 'Every day'],
  ['weekdays', 'Weekdays'],
  ['weekly', 'On chosen days'],
  ['4', 'Every 4 hours'],
  ['6', 'Every 6 hours'],
  ['12', 'Every 12 hours'],
  ['once', 'Once'],
] as const;

export function patternFor(id: string, previous?: SchedulePattern): SchedulePattern {
  const at = previous && 'at' in previous ? previous.at.split('T').at(-1) || '09:00' : '09:00';
  if (id === 'once') return { type: id, at: nextFullHour() };
  if (id === 'daily' || id === 'weekdays') return { type: id, at };
  if (id === 'weekly') return { type: id, at, days: [1] };
  return { type: 'every_n_hours', n: Number(id) };
}

/** The start of the next hour in the `datetime-local` format a one-off is saved in. */
export function nextFullHour(now = new Date()): string {
  const next = new Date(now);
  next.setHours(next.getHours() + 1, 0, 0, 0);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}T${pad(next.getHours())}:00`;
}
