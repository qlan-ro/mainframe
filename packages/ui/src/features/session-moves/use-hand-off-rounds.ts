/** Moves hand-offs between people along in the background: what this person sent, and what they received. */
import { useEffect } from 'react';
import type { Account } from '../cloud/account';
import { useRemoteDaemons } from '../daemon/use-daemon-registry';
import { forgetHeld, reconcileIncoming } from './held-handoffs';
import { askWorker, knownWorkers, type Asked } from './known-workers';
import type { WatchedProject } from './offers';
import { advanceOutgoing, holdersOf, openSent } from './outgoing-offers';

const ROUND_MS = 5000;
/** Every third round asks every worker, the others only those with files someone may be waiting for. */
const FULL_EVERY = 3;

async function round(account: Account, projects: readonly WatchedProject[], full: boolean) {
  const holders = holdersOf(openSent(projects));
  const workers = knownWorkers().filter(({ id }) => full || holders.has(id));
  const answers = await Promise.all(workers.map(askWorker));
  if (account.signal.aborted) return;
  const asked = answers.filter((answer): answer is Asked => !!answer);
  await Promise.all([
    ...asked.map((one) => advanceOutgoing(account, projects, one, full)),
    full && reconcileIncoming(account, asked),
  ]);
}

interface Rounds {
  account: Account | undefined;
  /** The watched projects as JSON, so an equal list doesn't start over. */
  scope: string;
  /** Reads the offers again. Runs before every full round, also in a hidden window while an offer is out. */
  refresh: (account: Account, projects: readonly WatchedProject[]) => Promise<unknown>;
}

export function useHandOffRounds({ account, scope, refresh }: Rounds) {
  useRemoteDaemons();
  useEffect(() => {
    if (!account) return;
    const projects = JSON.parse(scope) as WatchedProject[];
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function next(count: number) {
      const full = count % FULL_EVERY === 0;
      try {
        if (full && (!document.hidden || openSent(projects).length)) await refresh(account!, projects);
        if (!stopped) await round(account!, projects, full);
      } catch {
        // The next round starts from what the workers and Cloud say then.
      }
      if (!stopped && !account!.signal.aborted) timer = setTimeout(() => void next(count + 1), ROUND_MS);
    }
    void next(0);
    return () => {
      stopped = true;
      clearTimeout(timer);
      forgetHeld();
    };
  }, [account, scope, refresh]);
}
