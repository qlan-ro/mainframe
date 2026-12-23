import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { useViewTabs, type ViewTab } from '@/store/view-tabs';
import { useProjectSettings } from '../project-settings-store';

/** The tab a page shows. Undefined until a project knows whether it has anything for its Overview. */
export function usePageTab(pageId: string) {
  const chosen = useViewTabs((s) => s.tabs[pageId]) ?? (pageId === MY_WORK ? 'overview' : undefined);
  const show = useViewTabs((s) => s.show);
  // Find searches the conversation, so it shows it while it is open.
  const finding = useFindInChatStore((s) => s.isOpen);
  function choose(tab: ViewTab) {
    if (finding) useFindInChatStore.getState().close();
    useProjectSettings.getState().close(pageId);
    show(pageId, tab);
  }
  return { tab: finding ? ('chat' as const) : chosen, choose };
}
