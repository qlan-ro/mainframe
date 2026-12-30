/**
 * activity-view — how much background work is live.
 *
 * `BackgroundActivityTask` carries no status field: the daemon filters the list
 * to running work before it ships, so the count is the length. The seam exists
 * so the rail badge, the section badge, and the tooltip all read the same rule.
 */
import type { BackgroundActivityTask } from '@qlan-ro/mainframe-types';

export function runningCount(tasks: readonly BackgroundActivityTask[]): number {
  return tasks.length;
}
