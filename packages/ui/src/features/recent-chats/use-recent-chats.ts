import { useEffect, useEffectEvent } from 'react';
import { useAui, useAuiState, type AssistantClient } from '@assistant-ui/react';
import { findByChatId } from '@/features/chat/orchestration/use-session-items';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { log, onCloseTabMenu } from '@/lib/tauri/bridge';
import { recentChat, useRecentChats } from './recent-chats';

const OPEN_DIALOG = '[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]';

function step(threads: AssistantClient['threads'], direction: 1 | -1): void {
  const { mainThreadId, threadItems } = threads.getState();
  const active = findByChatId(threadItems, mainThreadId)?.remoteId ?? mainThreadId;
  const { ids, sendToBack } = useRecentChats.getState();
  const target = recentChat(ids, threadItems, active, direction);
  if (target == null) return;
  if (direction === 1) sendToBack(active);
  threads.switchToThread(target);
}

/** ⌘W is the native menu's Previous Chat item, so it arrives as an event and not as a key. */
function useCloseMenu(onClose: () => void): void {
  const close = useEffectEvent(() => {
    if (document.querySelector(OPEN_DIALOG) == null) onClose();
  });
  useEffect(() => {
    let disposed = false;
    const subscription = onCloseTabMenu(() => {
      if (!disposed) close();
    }).catch((error: unknown) => log('warn', 'recent-chats', 'Could not listen for ⌘W', String(error)));
    return () => {
      disposed = true;
      void subscription.then((unlisten) => unlisten?.());
    };
  }, []);
}

/** Records each chat that comes on screen; ⌘W and ⌃⇥ step back through them, ⌃⇧⇥ forward. */
export function useRecentChatNavigation(): void {
  const { threads } = useAui();
  const mainThreadId = useAuiState((s) => s.threads.mainThreadId);
  const chatId = useAuiState((s) => findByChatId(s.threads.threadItems, s.threads.mainThreadId)?.remoteId);
  const visit = useRecentChats((s) => s.visit);
  useEffect(() => {
    if (mainThreadId) visit(chatId ?? mainThreadId, mainThreadId);
  }, [mainThreadId, chatId, visit]);

  useCloseMenu(() => step(threads, 1));
  useShortcutAction('sessions.tab-next', () => step(threads, 1));
  useShortcutAction('sessions.tab-prev', () => step(threads, -1));
}
