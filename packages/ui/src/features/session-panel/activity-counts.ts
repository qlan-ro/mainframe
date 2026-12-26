import type { ActivityEntry } from './activity-model';

/** Says what a folded section leaves out: work that waits has no row there. */
export function activityCounts(ongoing: readonly ActivityEntry[]): string {
  const count = (state: ActivityEntry['state']) => ongoing.filter((row) => row.state === state).length;
  const [queued, scheduled] = [count('queued'), count('scheduled')];
  return [
    [count('running'), 'running'],
    [queued + scheduled, queued && scheduled ? 'waiting' : queued ? 'queued' : 'scheduled'],
  ]
    .filter(([total]) => total)
    .map((part) => part.join(' '))
    .join(' · ');
}
