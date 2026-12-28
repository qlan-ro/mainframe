import { create } from 'zustand';
import { useAui, useAuiState } from '@assistant-ui/react';
import { findByChatId } from '@/features/chat/orchestration/use-session-items';
import { SessionRowRename } from '@/features/sessions/SessionRowRename';

const useRenaming = create<{ tabId?: string }>(() => ({}));

export const renameTab = (tabId: string) => useRenaming.setState({ tabId });
export const useIsRenaming = (tabId: string) => useRenaming((s) => s.tabId === tabId);

/** The name of a chat's tab while it is being changed. */
export function TabRename({ chatId, title }: { chatId: string; title: string }) {
  const aui = useAui();
  const id = useAuiState((s) => findByChatId(s.threads.threadItems, chatId)?.id ?? chatId);
  const done = () => useRenaming.setState({ tabId: undefined });
  return (
    // A press in the field must not reach the tab, which keeps the focus where it was.
    <span className="flex w-36" onMouseDown={(event) => event.stopPropagation()}>
      <SessionRowRename
        initialTitle={title}
        onCancel={done}
        onCommit={(name) => {
          void aui.threads.item({ id }).rename(name);
          done();
        }}
      />
    </span>
  );
}
