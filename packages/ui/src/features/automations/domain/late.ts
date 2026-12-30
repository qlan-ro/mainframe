/** Why a scheduled run did not start on time, in words. */
import { formatClock } from '@/lib/format-clock';
import type { AutomationMissReason, AutomationRunSummary } from '../contract';
import { formatPastMoment } from './moments';

const WHY: Record<AutomationMissReason, string> = {
  asleep: 'the Mac was asleep',
  off: 'Mainframe wasn’t running',
};

export const didntRun = (reason?: AutomationMissReason) =>
  reason ? `Didn’t run, because ${WHY[reason]}` : 'Didn’t run';

/** "Started late, at 10:47 AM. It was due at 3:30 AM, but the Mac was asleep." */
export function lateStart({ startedAt, late }: AutomationRunSummary): string | undefined {
  if (!late) return undefined;
  const due = formatPastMoment(late.dueAt, startedAt).replace(/^today /, '');
  const why = late.reason ? `, but ${WHY[late.reason]}` : '';
  return `Started late, at ${formatClock(startedAt)}. It was due ${due}${why}.`;
}
