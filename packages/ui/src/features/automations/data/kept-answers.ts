/** What was entered in a run's question and not sent. It outlives the question on screen, by worker and interaction. */
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { createShelf } from '@/lib/unsent-shelf';

export type AnswerValue = string | string[];
export interface KeptAnswers {
  runId: string;
  answers: Record<string, AnswerValue>;
  /** Fields passed over with Skip. */
  skipped: readonly string[];
  /** The question on screen. */
  item?: string;
}

const shelf = createShelf<KeptAnswers>();
const workerId = () => getActiveDaemon().id;

export const readAnswers = (interactionId: string) => shelf.peek(workerId(), interactionId);
export const keepAnswers = (interactionId: string, kept: KeptAnswers) => shelf.keep(workerId(), interactionId, kept);

/** The active worker's questions that nobody can answer any more. */
export function dropAnswers(gone: (interactionId: string, runId: string) => boolean): void {
  const worker = workerId();
  for (const id of shelf.ids(worker)) if (gone(id, shelf.peek(worker, id)!.runId)) shelf.take(worker, id);
}
