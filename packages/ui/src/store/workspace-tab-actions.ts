import { requestConfirm } from '@/lib/confirm-bridge';
import { discardArtifacts, unsavedIn } from './artifact-tab';
import { useLayoutStore } from './layout';
import { useActiveBasesStore } from './active-bases-store';
import { filterRunByScope } from './run-scope-filter';
import { paneWithPageFocus } from './web-page-focus';
import type { RunPane, RunTab } from './run-pane';

function focusedPane(): string | undefined {
  const element = document.activeElement?.closest<HTMLElement>('[data-workspace-pane]');
  return paneWithPageFocus() ?? element?.dataset.workspacePane;
}

/** Puts the focus on the open tab when the closed or hidden one took it along. */
function focusOpenTab(paneId: string): void {
  requestAnimationFrame(() => {
    const at = document.activeElement;
    if (at && at !== document.body && !at.matches('[data-workspace-pane]')) return;
    const open = '[aria-selected="true"][role="tab"]';
    const tab =
      document.querySelector<HTMLElement>(`[data-workspace-pane="${CSS.escape(paneId)}"] ${open}`) ??
      document.querySelector<HTMLElement>(`[data-workspace-pane] ${open}`);
    tab?.focus();
  });
}

export async function closeWorkspaceTabs(pane: RunPane, tabs: RunTab[]) {
  const { activeSessionId, closeRunTab } = useLayoutStore.getState();
  const hadFocus = focusedPane() === pane.id;
  const terminals = tabs.filter((t) => t.kind === 'terminal');
  if (
    terminals.length &&
    !(await requestConfirm({
      title: terminals.length === 1 ? 'Close terminal?' : 'Close terminals?',
      body: 'Closing stops the programs running in ' + terminals.map((t) => t.title).join(', ') + '.',
      confirmLabel: 'Close and stop',
      destructive: true,
    }))
  )
    return;
  if (unsavedIn(tabs).length && !(await discardArtifacts(tabs))) return;
  const current = useLayoutStore.getState();
  if (current.activeSessionId !== activeSessionId) return;
  const open = current.run?.panes.find((p) => p.id === pane.id);
  for (const tab of tabs) {
    if (open?.tabs.some((t) => t.id === tab.id && t.kind === tab.kind)) closeRunTab(pane.id, tab.id);
  }
  if (hadFocus) focusOpenTab(pane.id);
}

export function workspaceKey(action: 'close' | 'previous' | 'next') {
  const paneId = focusedPane();
  if (!paneId) return false;
  const { run, activateRunTab } = useLayoutStore.getState();
  const scoped = filterRunByScope(run, useActiveBasesStore.getState().scopeKey);
  const pane = scoped?.panes.find((p) => p.id === paneId);
  if (!pane) return false;
  const index = pane.tabs.findIndex((t) => t.id === pane.active);
  if (index < 0) return false;
  if (action === 'close') void closeWorkspaceTabs(pane, [pane.tabs[index]!]);
  else {
    const next = (index + (action === 'next' ? 1 : -1) + pane.tabs.length) % pane.tabs.length;
    activateRunTab(pane.id, pane.tabs[next]!.id);
    focusOpenTab(pane.id);
  }
  return true;
}
