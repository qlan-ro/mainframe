import { useLastClosed } from '@/store/closed-workspace-tabs';
import { useLayoutStore } from '@/store/layout';
import { openChatTab } from '@/features/workspace-chat/conversation-tabs';
import { emitSurfaceIntent } from '@/store/surface-intents';

export function useReopenWorkspaceTab(paneId?: string) {
  const session = useLayoutStore((s) => s.activeSessionId);
  const { tab, clear } = useLastClosed(session);
  if (!tab) return null;
  return {
    label: 'Reopen ' + tab.title,
    run: () => {
      if (useLayoutStore.getState().activeSessionId !== session) return;
      if (tab.kind === 'chat' && tab.chatId)
        openChatTab({ chatId: tab.chatId, role: tab.role ?? 'session', title: tab.title });
      else if (tab.artifact) emitSurfaceIntent({ type: 'open-artifact-tab', title: tab.title, target: tab.artifact });
      else if (tab.kind === 'url') emitSurfaceIntent({ type: 'open-url-tab', url: tab.url, paneId });
      else if (tab.path) {
        if (tab.kind === 'diff')
          emitSurfaceIntent({
            type: 'open-diff',
            path: tab.path,
            mode: 'permanent',
            original: tab.original,
            modified: tab.modified,
          });
        else emitSurfaceIntent({ type: 'open-file', path: tab.path, resolved: true, mode: 'permanent' });
      }
      clear();
    },
  };
}
