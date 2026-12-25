/**
 * Terminals run on this Mac whichever worker their session is on, so a worker switch leaves them
 * alone: they wait in their session's workspace. Two kinds need help to stay in reach: those of an
 * unsent session, whose id is new after each switch, and those of a worker the person can no longer reach.
 */
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useLayoutStore } from './layout';
import { isDraftSessionId } from './layout-persist';
import { placeInLayout } from './layout-placement';
import { addRunTab, closeRunTab, type RunState } from './run-pane';
import { killAndDisposeCachedTerminals } from './terminal-cleanup';

const waitingId = () => `__LOCALID_waiting:${getActiveDaemon().id}`;

/** Leaves an unsent session's workspace waiting. One that waits already takes in the terminals and stays. */
function park(draftId: string): void {
  const { sessions, activeSessionId, adoptSession } = useLayoutStore.getState();
  const terminals = (sessions.get(draftId)?.run?.panes ?? []).flatMap((pane) =>
    pane.tabs.filter((tab) => tab.kind === 'terminal'),
  );
  if (terminals.length === 0) return;
  const id = waitingId();
  const waiting = sessions.get(id);
  if (!waiting) return adoptSession(draftId, id);
  const run = terminals.reduce<RunState | null>((into, tab) => addRunTab(into, tab), waiting.run);
  const merged = { ...waiting, layout: placeInLayout(waiting.layout, 'workspace'), run };
  const next = new Map(sessions).set(id, merged);
  next.delete(draftId);
  const onScreen = activeSessionId === draftId || activeSessionId === id;
  useLayoutStore.setState({
    sessions: next,
    ...(onScreen && { activeSessionId: id, layout: merged.layout, run }),
  });
}

/** Before a switch: an unsent session's workspace waits for the person to be back on this worker. */
export function parkDraftTerminals(): void {
  for (const id of useLayoutStore.getState().sessions.keys()) {
    if (isDraftSessionId(id) && !id.startsWith('__LOCALID_waiting:')) park(id);
  }
}

/** Before New clears the unsent session: terminals it holds out of sight wait for the one New opens. */
export function parkHiddenDraftTerminals(draftId: string): void {
  if (useLayoutStore.getState().activeSessionId !== draftId) park(draftId);
}

/** Gives a new unsent session the workspace that waits on this worker. */
export function takeBackDraftTerminals(draftId: string): void {
  const { sessions, adoptSession } = useLayoutStore.getState();
  if (!sessions.has(draftId)) adoptSession(waitingId(), draftId);
}

type Gone = (workerId: string) => boolean;

const terminalsOf = (run: RunState | null, gone: Gone) =>
  (run?.panes ?? []).flatMap((pane) =>
    pane.tabs
      .filter((tab) => tab.kind === 'terminal' && tab.daemonId !== undefined && gone(tab.daemonId))
      .map((tab) => ({ paneId: pane.id, tabId: tab.id })),
  );

const withoutTerminalsOf = (run: RunState | null, gone: Gone) =>
  terminalsOf(run, gone).reduce<RunState | null>(
    (rest, { paneId, tabId }) => rest && closeRunTab(rest, paneId, tabId),
    run,
  );

function terminalIdsOf(gone: Gone): string[] {
  const { run, sessions } = useLayoutStore.getState();
  const runs = [run, ...[...sessions.values()].map((ws) => ws.run)];
  return [...new Set(runs.flatMap((each) => terminalsOf(each, gone).map(({ tabId }) => tabId)))];
}

export const hasTerminalsOf = (gone: Gone): boolean => terminalIdsOf(gone).length > 0;

/** Closes the terminals of these workers' sessions, with `forgetWorkers`: no tab leads to them any more. */
export function closeTerminalsOf(gone: Gone): void {
  const ids = terminalIdsOf(gone);
  if (ids.length === 0) return;
  killAndDisposeCachedTerminals(ids);
  const { run, sessions } = useLayoutStore.getState();
  useLayoutStore.setState({
    run: withoutTerminalsOf(run, gone),
    sessions: new Map([...sessions].map(([id, ws]) => [id, { ...ws, run: withoutTerminalsOf(ws.run, gone) }])),
  });
}
