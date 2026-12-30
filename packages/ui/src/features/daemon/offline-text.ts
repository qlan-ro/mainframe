import { formatClock } from '@/lib/format-clock';
import { dayAndTime } from './last-answered';

export const agents = (n: number) => (n === 1 ? '1 agent was' : `${n} agents were`);

/** "Studio hasn’t answered since 14:20", with the day once that was before today. */
export function silentSince(worker: string, answeredAt: number | undefined, now = Date.now()): string {
  if (answeredAt === undefined) return `${worker} is offline`;
  const when = dayAndTime(answeredAt, now);
  return `${worker} hasn’t answered since ${when.startsWith('today') ? formatClock(answeredAt) : when}`;
}
