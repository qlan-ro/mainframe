import { useViewTabs } from '@/store/view-tabs';
import { useFindInChatStore } from '@/features/chat/find/find-in-chat-store';
import { useLayoutStore } from '@/store/layout';
import { useDirectory } from '../bot-listings';
import { useProjectSettings } from '../project-settings-store';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';

/** The Overview or the project settings cover the conversation of Home or a project. */
export function usePageShown(): boolean {
  const chatId = useLayoutStore((s) => s.activeSessionId);
  const pageId = useDirectory((s) => {
    for (const [id, { data }] of s.entries) if (data?.bots.some((b) => b.coordinator && b.chatId === chatId)) return id;
  });
  const tab = useViewTabs((s) => pageId && (s.tabs[pageId] ?? (pageId === MY_WORK ? 'overview' : undefined)));
  const finding = useFindInChatStore((s) => s.isOpen);
  const settings = useProjectSettings((s) => pageId !== undefined && s.projectId === pageId);
  return settings || (tab === 'overview' && !finding);
}
