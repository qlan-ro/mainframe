/**
 * Delegated task results (T1f). The daemon delivers a finished task to its
 * parent as a `<mainframe-task-result>` message; the task's own card shows that
 * result. Which message a card absorbs is the daemon's (`absorbedBy` on the turn
 * stamp); this reads what the messages say.
 */
import type { TranscriptMessage } from '@/features/chat/view-model/transcript-message';
import type { TaskStatus } from '@qlan-ro/mainframe-types';
import { parseTaskResults, type TaskResultMarker } from './agent-message';
import { isTaskStatus } from '../orchestration/delegate-result';

/** Messages keep their identity while they don't change, so each is parsed once. */
const resultsOf = new WeakMap<TranscriptMessage, readonly TaskResultMarker[]>();
const NONE: readonly never[] = [];

function memo<T>(cache: WeakMap<TranscriptMessage, T>, message: TranscriptMessage, build: () => T): T {
  const known = cache.get(message);
  if (known !== undefined) return known;
  const value = build();
  cache.set(message, value);
  return value;
}

export function taskResultsIn(message: TranscriptMessage): readonly TaskResultMarker[] {
  if (message.role !== 'user') return NONE;
  return memo(resultsOf, message, () => {
    const text = message.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('');
    return parseTaskResults(text) ?? NONE;
  });
}

/** Each task's status as its latest delivered result carries it. */
export function taskResultStatuses(messages: readonly TranscriptMessage[]): Map<string, TaskStatus> {
  const statuses = new Map<string, TaskStatus>();
  for (const message of messages)
    for (const { taskId, status } of taskResultsIn(message)) if (isTaskStatus(status)) statuses.set(taskId, status);
  return statuses;
}

/** A task's latest delivered result. */
export function taskResult(messages: readonly TranscriptMessage[], taskId: string): TaskResultMarker | undefined {
  for (let index = messages.length - 1; index >= 0; index--) {
    const found = taskResultsIn(messages[index]!).filter((result) => result.taskId === taskId);
    if (found.length) return found[found.length - 1];
  }
  return undefined;
}
