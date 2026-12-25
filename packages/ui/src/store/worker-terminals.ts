/**
 * Terminals run on this Mac whichever worker their session is on, so a worker switch leaves them
 * alone: they wait in their session's workspace. Two kinds need help to stay in reach: those of an
 * unsent session, whose id is new after each switch, and those of a worker that is removed.
 */
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useLayoutStore } from './layout';
import { isDraftSessionId } from './layout-persist';
import { closeRunTab, tabIdsInRun, type RunState } from './run-pane';
import { killAndDisposeCachedTerminals } from './terminal-cleanup';

const waitingId = () => `__LOCALID_waiting:${getActiveDaemon().id}`;

/** Before a switch: an unsent session's workspace waits for the person to be back on this worker. */
export function parkDraftTerminals(): void {
  const { sessions, adoptSession } = useLayoutStore.getState();
  for (const [id, { run }] of sessions) {
    if (!isDraftSessionId(id) || id.startsWith('__LOCALID_waiting:')) continue;
    if (tabIdsInRun(run, 'terminal').length > 0) adoptSession(id, waitingId());
  }
}

/** Gives a new unsent session the workspace that waits on this worker. */
export function takeBackDraftTerminals(draftId: string): void {
  const { sessions, adoptSession } = useLayoutStore.getState();
  if (!sessions.has(draftId)) adoptSession(waitingId(), draftId);
}

const terminalsOf = (run: RunState | null, daemonId: string) =>
  (run?.panes ?? []).flatMap((pane) =>
    pane.tabs
      .filter((tab) => tab.kind === 'terminal' && tab.daemonId === daemonId)
      .map((tab) => ({ paneId: pane.id, tabId: tab.id })),
  );

const withoutTerminalsOf = (run: RunState | null, daemonId: string) =>
  terminalsOf(run, daemonId).reduce<RunState | null>(
    (rest, { paneId, tabId }) => rest && closeRunTab(rest, paneId, tabId),
    run,
  );

/** Closes the terminals of a removed worker's sessions: no tab leads to them any more. */
export function closeTerminalsOf(daemonId: string): void {
  const { run, sessions } = useLayoutStore.getState();
  const runs = [run, ...[...sessions.values()].map((ws) => ws.run)];
  const ids = new Set(runs.flatMap((each) => terminalsOf(each, daemonId).map(({ tabId }) => tabId)));
  if (ids.size === 0) return;
  killAndDisposeCachedTerminals([...ids]);
  useLayoutStore.setState({
    run: withoutTerminalsOf(run, daemonId),
    sessions: new Map([...sessions].map(([id, ws]) => [id, { ...ws, run: withoutTerminalsOf(ws.run, daemonId) }])),
  });
}
