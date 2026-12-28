/**
 * How a delegated task stands, from the three places that say so: the result
 * delivered to its parent, its chat's row in the session list, and what its own
 * call returned. Pure. A delivered result is the last word; the list can lag
 * behind it or not hold the chat at all.
 */
import { isTerminalTaskStatus, type ChatDelegation, type TaskStatus } from '@qlan-ro/mainframe-types';
import type { ToolTiming } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { DelegateResult } from '@qlan-ro/mainframe-client-core/transcript/orchestration/delegate-result';
import type { RowStatus } from '../messages/turn/tool-icons';

export interface TaskSources {
  readonly delivered?: TaskStatus;
  readonly listed?: TaskStatus;
  /** From the call's own return: final only for a call that waited. */
  readonly launched?: TaskStatus;
}

export function taskStatusOf({ delivered, listed, launched }: TaskSources): TaskStatus | undefined {
  if (delivered) return delivered;
  if (listed && isTerminalTaskStatus(listed)) return listed;
  if (launched && isTerminalTaskStatus(launched)) return launched;
  return listed;
}

/**
 * A finished task's chat can be resumed, and is going again while it runs. A
 * failed or stopped one is not: its chat only winds down.
 */
export function resumed(status: TaskStatus, chatRunning: boolean): boolean {
  return chatRunning && (status === 'completed' || status === 'interrupted');
}

/**
 * When the task began and ended. Its call's return holds the end only if the call waited; its chat's row (`listed`) holds
 * it for one that finished later. One going again after its end has no start of its own, so it gets no time.
 */
export function taskTiming(
  { createdAt, completedAt }: DelegateResult,
  listed: ChatDelegation | undefined,
  call: ToolTiming | undefined,
  task: TaskStatus | undefined,
  running: boolean,
): ToolTiming | undefined {
  const startedAt = createdAt ?? call?.startedAt;
  if (startedAt === undefined) return undefined;
  if (task === undefined || !isTerminalTaskStatus(task)) return { startedAt };
  const endedAt = completedAt ?? (listed?.completedAt ? Date.parse(listed.completedAt) : undefined);
  return running || endedAt === undefined ? undefined : { startedAt, completedAt: endedAt };
}

export const TASK_ROW_STATUS: Record<TaskStatus, RowStatus> = {
  queued: 'queued',
  running: 'running',
  waiting: 'needs-you',
  completed: 'success',
  failed: 'failed',
  cancelled: 'stopped',
  interrupted: 'interrupted',
};

/** A task's status in words: on its row in the transcript and in its tab. */
export const TASK_LABELS: Partial<Record<RowStatus, string>> = {
  queued: 'queued',
  running: 'running',
  'needs-you': 'waiting on you',
  success: 'completed',
  failed: 'failed',
  stopped: 'stopped',
  interrupted: 'interrupted',
  unknown: 'no result',
};

/** `needsYou`: the task's chat, or one below it, has an open request. `going`: its chat runs. */
export function taskRowStatus(task: TaskStatus, needsYou: boolean, going: boolean): RowStatus {
  if (needsYou) return 'needs-you';
  return resumed(task, going) ? 'running' : TASK_ROW_STATUS[task];
}
