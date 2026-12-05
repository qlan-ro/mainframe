import { useAui } from '@assistant-ui/react';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { useSessionTabsStore } from './store';
import { canonicalTabId, displayedTabIds, nextTabId, tabAtIndex } from './tabs-model';

export function useSessionTabShortcuts(): void {
  const { threads } = useAui();
  const switchTab = (resolve: (ordered: string[], active: string) => string | null) => {
    const { mainThreadId, threadItems } = threads.getState();
    const active = canonicalTabId(mainThreadId, threadItems);
    const target = resolve(displayedTabIds(useSessionTabsStore.getState()), active);
    if (target != null && target !== active) threads.switchToThread(target);
  };

  useShortcutAction('sessions.tab-by-index', (index) => switchTab((ordered) => tabAtIndex(ordered, index)));
  useShortcutAction('sessions.tab-next', () => switchTab((ordered, active) => nextTabId(ordered, active, 1)));
  useShortcutAction('sessions.tab-prev', () => switchTab((ordered, active) => nextTabId(ordered, active, -1)));
}
