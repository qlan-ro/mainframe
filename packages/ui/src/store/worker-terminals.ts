/**
 * Terminals run on this Mac whichever worker their session is on, so a worker switch leaves them
 * alone: they stay in their session's workspace. Two kinds need help to stay in reach: those of an
 * unsent session, whose id is new after each switch, and those of a worker the person can no longer reach.
 *
 * An unsent session's terminals wait here, each for the worker and launch scope it was opened in,
 * until an unsent session in that place is on screen (`use-waiting-terminals.ts`).
 */
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useLayoutStore } from './layout';
import { isDraftSessionId } from './layout-persist';
import { closeRunTab, type RunState, type RunTab } from './run-pane';
import { killAndDisposeCachedTerminals } from './terminal-cleanup';

let waiting: RunTab[] = [];

const terminalsIn = (run: RunState | null | undefined): RunTab[] =>
  (run?.panes ?? []).flatMap((pane) => pane.tabs.filter((tab) => tab.kind === 'terminal'));

/** Takes tabs out of every workspace without ending what runs in them. */
function detach(tabs: readonly RunTab[]): void {
  const ids = new Set(tabs.map(({ id }) => id));
  const without = (run: RunState | null) =>
    (run?.panes ?? []).reduce<RunState | null>(
      (rest, pane) =>
        pane.tabs
          .filter(({ id }) => ids.has(id))
          .reduce((left, tab) => left && closeRunTab(left, pane.id, tab.id), rest),
      run,
    );
  const { run, sessions } = useLayoutStore.getState();
  useLayoutStore.setState({
    run: without(run),
    sessions: new Map([...sessions].map(([id, ws]) => [id, { ...ws, run: without(ws.run) }])),
  });
}

function park(draftIds: readonly string[]): void {
  const { sessions } = useLayoutStore.getState();
  const tabs = draftIds.flatMap((id) => terminalsIn(sessions.get(id)?.run));
  if (tabs.length === 0) return;
  waiting = [...waiting, ...tabs];
  detach(tabs);
}

/** Before a worker switch, which ends every unsent session's id. */
export const parkDraftTerminals = (): void =>
  park([...useLayoutStore.getState().sessions.keys()].filter(isDraftSessionId));

/** Before New clears the unsent session, when that one is not on screen. */
export function parkHiddenDraftTerminals(draftId: string): void {
  if (useLayoutStore.getState().activeSessionId !== draftId) park([draftId]);
}

/** Gives the session on screen the terminals that wait for its place on the active worker. */
export function takeBackTerminals(scopeKey: string | null): void {
  const { id: daemonId } = getActiveDaemon();
  const here = waiting.filter((tab) => tab.daemonId === daemonId && (tab.scopeKey ?? null) === scopeKey);
  waiting = waiting.filter((tab) => !here.includes(tab));
  for (const tab of here) useLayoutStore.getState().addRunTab(tab);
}

type Gone = (workerId: string) => boolean;

function terminalsOf(gone: Gone): RunTab[] {
  const { run, sessions } = useLayoutStore.getState();
  const shown = [run, ...[...sessions.values()].map((ws) => ws.run)].flatMap(terminalsIn);
  return [...waiting, ...shown].filter(({ daemonId }) => daemonId !== undefined && gone(daemonId));
}

export const hasTerminalsOf = (gone: Gone): boolean => terminalsOf(gone).length > 0;

/** Closes the terminals of these workers' sessions, with `forgetWorkers`: no tab leads to them any more. */
export function closeTerminalsOf(gone: Gone): void {
  const tabs = terminalsOf(gone);
  if (tabs.length === 0) return;
  killAndDisposeCachedTerminals([...new Set(tabs.map(({ id }) => id))]);
  waiting = waiting.filter((tab) => !tabs.includes(tab));
  detach(tabs);
}
