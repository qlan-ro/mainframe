import { useSyncExternalStore } from 'react';
import type { WorkEnd } from '@qlan-ro/mainframe-client-core';
import type { BackgroundTask } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';

/** How long a Stop may take to show, a request that never answers included, before it can be asked for again. */
const STOP_RETRY_MS = 10_000;

/** The Stops on their way. Each one's timer also tells it from a later one. */
const pending = new Map<string, ReturnType<typeof setTimeout>>();
/** Work someone stopped here, which already got its message. */
const stoppedHere = new Set<string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const changed = () => listeners.forEach((listener) => listener());

function release(key: string): void {
  if (!pending.has(key)) return;
  clearTimeout(pending.get(key));
  pending.delete(key);
  changed();
}

/** Reserved for tests: a Stop outlives the control that asked for it. */
export function resetStops(): void {
  for (const key of [...pending.keys()]) release(key);
  stoppedHere.clear();
}

export const wasStoppedHere = (key: string): boolean => stoppedHere.has(key);

/** A run of a background task, the same from every place that can stop it. A later run of it is another. */
export function backgroundStopKey(chatId: string | undefined, task: BackgroundTask | null | undefined): string {
  return JSON.stringify([getActiveDaemon().id, chatId, task?.id, task?.startedAt]);
}

export function delegatedStopKey(parentChatId: string | null | undefined, taskId: string | undefined): string {
  return JSON.stringify([getActiveDaemon().id, parentChatId, taskId]);
}

/** Resolves once the work is stopped, or with how an ACP stop ended: only `stopped` is a success. */
export type StopRequest = () => Promise<WorkEnd | void>;

/**
 * One Stop at a time for what `work` names, whichever control asked: until the request
 * fails, or it had time to take effect. A control may leave the document meanwhile, as
 * a row of the virtualized transcript does, or stop offering it without the work ending.
 */
export function useStop(title: string, request: StopRequest | undefined, work: string) {
  const stopping = useSyncExternalStore(subscribe, () => pending.has(work));
  const stop = async () => {
    if (!request || pending.has(work)) return;
    const mine = setTimeout(() => release(work), STOP_RETRY_MS);
    pending.set(work, mine);
    stoppedHere.add(work);
    changed();
    try {
      const end = await request();
      // Accepted but never seen to end: it can be asked for again, and nothing claims it stopped.
      if (end === 'unconfirmed' && pending.get(work) === mine) release(work);
      if (end === undefined || end === 'stopped') mfToast.success(`Stopped “${title}”`);
      else stoppedHere.delete(work);
    } catch (error) {
      stoppedHere.delete(work);
      if (pending.get(work) === mine) release(work);
      mfToast.error(`Couldn’t stop “${title}”`, { description: errorMessage(error) });
    }
  };
  return { onStop: request && (() => void stop()), stopping: request !== undefined && stopping };
}
