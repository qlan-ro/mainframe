/**
 * store/run-scope-filter.ts — scope-filter the global Run state for display.
 *
 * Workspace tabs are GLOBAL (a single `layout.run`) and every tab carries its own
 * `scopeKey` (`buildLaunchScope(projectId, effectivePath)`) — captured at
 * creation from the active session (launch configs, terminals, and Files
 * files alike). The workspace surface must show only the tabs belonging to the
 * ACTIVE session's launch scope — otherwise a tab opened under project/worktree
 * A keeps rendering after the user switches to a session under project/worktree
 * B (the tab "leak").
 *
 * Pure view-derivation: the global store is untouched; this only shapes what
 * the workspace renders for the current scope.
 */
import { useActiveBasesStore } from './active-bases-store';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isConversationTab, type RunPane, type RunState, type RunTab } from './run-pane';

const projectOf = (scopeKey: string | null | undefined) => scopeKey?.slice(0, scopeKey.indexOf(':'));

/** A terminal keeps running where it was opened when its session moves to another folder of the project. */
function isMovedTerminal({ kind, scopeKey }: RunTab, activeScopeKey: string | null): boolean {
  return kind === 'terminal' && scopeKey != null && projectOf(scopeKey) === projectOf(activeScopeKey);
}

/**
 * Keep only the tabs whose scope matches `activeScopeKey`. A tab with no
 * `scopeKey` matches only a null active scope (an unresolved/draft session).
 * A chat or agent tab belongs to the session, so it shows in every scope: moving
 * the session to another worktree must not hide a chat with an unsent message.
 * Panes left empty are dropped; a pane whose active tab was dropped re-points
 * to its first survivor. Returns `null` when nothing remains (the workspace then
 * shows the empty picker).
 */
export function filterRunByScope(run: RunState | null, activeScopeKey: string | null): RunState | null {
  if (!run) return null;

  const daemonId = getActiveDaemon().id;
  const panes: RunPane[] = [];
  for (const pane of run.panes) {
    const tabs = pane.tabs.filter(
      (t) =>
        isConversationTab(t) ||
        ((!t.daemonId || t.daemonId === daemonId) &&
          ((t.scopeKey ?? null) === activeScopeKey || isMovedTerminal(t, activeScopeKey))),
    );
    if (tabs.length === 0) continue;
    const active = tabs.some((t) => t.id === pane.active) ? pane.active : tabs[0]!.id;
    panes.push({ ...pane, tabs, active });
  }

  if (panes.length === 0) return null;
  // Mirror closeRunTab: collapsing to a single pane resets its flex weights.
  return { ...run, panes, flex: panes.length === 1 ? [1, 1] : run.flex };
}

/**
 * True once nothing the user can see is left in the workspace. Tabs of another
 * launch scope stay in the panes unseen, so an empty `run` alone is too late:
 * the last VISIBLE tab is the one whose close collapses the panel (W5).
 */
export function nothingVisible(run: RunState | null, closed: RunTab | undefined): boolean {
  const active = useActiveBasesStore.getState().scopeKey;
  const own = closed?.scopeKey ?? null;
  let scope = own;
  if (closed == null || isConversationTab(closed)) scope = active;
  // It may come from another folder than the one shown.
  else if (closed.kind === 'terminal') scope = active ?? own;
  return filterRunByScope(run, scope) == null;
}
