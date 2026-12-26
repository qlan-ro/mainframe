import type { useAui } from '@assistant-ui/react';
import { latestListOutcome, sessionListEpoch, type ListOutcome } from '../runtime/list-load-state';

type Threads = Pick<ReturnType<typeof useAui>['threads'], 'reload'>;
type Refresh = (ids: readonly string[]) => Promise<ListOutcome>;

const WINDOW_MS = 200;

async function reloadList(threads: Threads): Promise<ListOutcome> {
  const epoch = sessionListEpoch();
  try {
    await threads.reload();
  } catch {
    return 'failed';
  }
  return latestListOutcome(epoch);
}

/** Loads every session: at once, then together at most every 200 ms. */
export function fullReloads(threads: Threads) {
  let cooling: ReturnType<typeof setTimeout> | null = null;
  let waiting: ((outcome: ListOutcome) => void)[] = [];

  function run(): Promise<ListOutcome> {
    if (cooling != null) return new Promise((resolve) => waiting.push(resolve));
    cooling = setTimeout(() => {
      cooling = null;
      if (waiting.length === 0) return;
      const asked = waiting;
      waiting = [];
      void run().then((outcome) => asked.forEach((done) => done(outcome)));
    }, WINDOW_MS);
    return reloadList(threads);
  }

  return {
    run,
    dispose(): void {
      if (cooling != null) clearTimeout(cooling);
      waiting.forEach((done) => done('stale'));
      waiting = [];
    },
  };
}

let named: Refresh | null = null;

/** The mounted list router lends its named read, so one reader orders these reads with the events. */
export function lendNamedRead(read: Refresh): () => void {
  named = read;
  return () => {
    if (named === read) named = null;
  };
}

/** Reads the chats this window just changed, and leaves every other row alone. */
export const refreshChats = (threads: Threads, ids: readonly string[]): Promise<ListOutcome> =>
  named ? named(ids) : reloadList(threads);

export const refreshMountedChats = (ids: readonly string[]) => named?.(ids);
