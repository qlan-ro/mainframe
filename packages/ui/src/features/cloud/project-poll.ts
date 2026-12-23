/**
 * When a loop over one shared project asks Cloud again. The workspace poll brings a
 * revision per project, so an unchanged one is left alone. A Cloud without revisions
 * is asked on the loop's own interval.
 */
import { create } from 'zustand';

/** How long a project nobody is looking at may wait. */
const AWAY_MS = 60_000;
/** An unchanged project is still read this often, in case something Cloud didn't count has moved. */
const UNCHANGED_MS = 30 * 60_000;
/** Timers fire a little early or late. */
const SLACK_MS = 500;

type State = { revisions: Readonly<Record<string, string>>; onScreen: ReadonlySet<string> };
const usePolls = create<State>(() => ({ revisions: {}, onScreen: new Set() }));

export const projectRevision = (projectId: string): string | undefined => usePolls.getState().revisions[projectId];
export const setProjectRevisions = (revisions: Record<string, string> = {}) => usePolls.setState({ revisions });
export const isOnScreen = (projectId: string) => usePolls.getState().onScreen.has(projectId);
export const anyOnScreen = () => usePolls.getState().onScreen.size > 0;
/** Names the shared projects the person is looking at. */
export function setOnScreen(projectIds: readonly string[]) {
  usePolls.setState({ onScreen: new Set(projectIds) });
}
export const onPollChange = (changed: () => void) => usePolls.subscribe(changed);

/** The last good read of a project: what Cloud's revision was then, and when it began. */
export interface Seen {
  revision?: string;
  at: number;
}

interface Pace {
  everyMs: number;
  awayMs?: number;
}

export function isDue(projectId: string, seen: Seen | undefined, { everyMs, awayMs = AWAY_MS }: Pace): boolean {
  if (!seen) return true;
  const revision = projectRevision(projectId);
  const age = Date.now() - seen.at + SLACK_MS;
  if (revision !== undefined && revision === seen.revision) return age >= UNCHANGED_MS;
  const known = revision !== undefined && seen.revision !== undefined;
  if (isOnScreen(projectId)) return known || age >= everyMs;
  return age >= (known ? awayMs : Math.max(awayMs, everyMs));
}

interface Loop extends Pace {
  projectId: string;
  signal: AbortSignal;
  /** Resolves to whether the read worked. */
  read: () => Promise<boolean>;
  /** The last read, when an earlier loop left one. */
  seen?: Seen;
}

/** Reads the project now and again whenever it is due, one read at a time. */
export function followProject({ projectId, signal, read, seen: earlier, ...pace }: Loop) {
  let seen = earlier;
  let reading = false;
  let stopped = false;
  async function check() {
    if (stopped || reading || signal.aborted || (seen && document.hidden) || !isDue(projectId, seen, pace)) return;
    const begun = { revision: projectRevision(projectId), at: Date.now() };
    reading = true;
    const worked = await read().catch(() => false);
    reading = false;
    seen = worked ? begun : { at: begun.at };
    // A change that came in meanwhile found the read under way.
    if (worked && begun.revision !== projectRevision(projectId)) void check();
  }
  const wake = () => void check();
  const timer = setInterval(wake, pace.everyMs);
  const unsubscribe = onPollChange(wake);
  window.addEventListener('focus', wake);
  wake();
  return {
    seen: () => seen,
    stop() {
      stopped = true;
      clearInterval(timer);
      unsubscribe();
      window.removeEventListener('focus', wake);
    },
  };
}
