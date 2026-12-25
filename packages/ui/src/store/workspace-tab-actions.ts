import { requestConfirm } from '@/lib/confirm-bridge';
import { useLayoutStore } from './layout';
import { useActiveBasesStore } from './active-bases-store';
import { filterRunByScope } from './run-scope-filter';
import type { RunPane, RunTab } from './run-pane';

export async function closeWorkspaceTabs(pane: RunPane, tabs: RunTab[]) {
  const { activeSessionId, closeRunTab } = useLayoutStore.getState();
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
  const current = useLayoutStore.getState();
  if (current.activeSessionId !== activeSessionId) return;
  const open = current.run?.panes.find((p) => p.id === pane.id);
  for (const tab of tabs) {
    if (open?.tabs.some((t) => t.id === tab.id && t.kind === tab.kind)) closeRunTab(pane.id, tab.id);
  }
}

export function workspaceKey(action: 'close' | 'previous' | 'next') {
  const element = document.activeElement?.closest<HTMLElement>('[data-workspace-pane]');
  if (!element) return false;
  const { run, activateRunTab } = useLayoutStore.getState();
  const scoped = filterRunByScope(run, useActiveBasesStore.getState().scopeKey);
  const pane = scoped?.panes.find((p) => p.id === element.dataset.workspacePane);
  if (!pane) return false;
  const index = pane.tabs.findIndex((t) => t.id === pane.active);
  if (index < 0) return false;
  if (action === 'close') void closeWorkspaceTabs(pane, [pane.tabs[index]!]);
  else {
    const next = (index + (action === 'next' ? 1 : -1) + pane.tabs.length) % pane.tabs.length;
    activateRunTab(pane.id, pane.tabs[next]!.id);
    requestAnimationFrame(() => {
      if (document.activeElement === document.body || document.activeElement === element) {
        document
          .querySelector<HTMLElement>(
            `[data-workspace-pane="${CSS.escape(pane.id)}"] [aria-selected="true"][role="tab"]`,
          )
          ?.focus();
      }
    });
  }
  return true;
}
