import { watchPageFocus } from '@/store/web-page-focus';
import { workspaceKey } from '@/store/workspace-tab-actions';
import { useEffect, useEffectEvent } from 'react';
import { useAui, useAuiState } from '@assistant-ui/react';
import { findByChatId } from '@/features/chat/orchestration/use-session-items';
import { takeTurn, useOpening } from '@/features/sessions/navigation-turn';
import { hasColumnGuest } from '@/features/sessions/new-thread/column-guest';
import { useOpenWorkerSession } from '@/features/sessions/sidebar/use-open-worker-session';
import { useShortcutAction } from '@/features/shortcuts/action-store';
import { isModalOpen } from '@/features/shortcuts/eligibility';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { log, onCloseTabMenu } from '@/lib/tauri/bridge';
import { recentChat, useRecentChats } from './recent-chats';

function useStep(): (direction: 1 | -1) => void {
  const { threads } = useAui();
  const openSession = useOpenWorkerSession();
  return (direction) => {
    // Going back from a teammate's session or a shared bot leads to the session behind it.
    if (direction === 1 && hasColumnGuest()) return void takeTurn();
    const { mainThreadId, threadItems } = threads.getState();
    const onScreen = findByChatId(threadItems, mainThreadId)?.remoteId ?? mainThreadId;
    const { session: opening } = useOpening.getState();
    const from = opening
      ? { workerId: opening.workerId, id: opening.chatId }
      : { workerId: getActiveDaemon().id, id: onScreen };
    const { chats, sendToBack } = useRecentChats.getState();
    const target = recentChat(chats, threadItems, from, direction);
    if (target == null) return;
    if (direction === 1) sendToBack(from);
    if ('session' in target) return openSession(target.session);
    takeTurn();
    threads.switchToThread(target.thread);
  };
}

/** ⌘W is the native menu's Previous Chat item, so it arrives as an event and not as a key. */
function useCloseMenu(onClose: () => void): void {
  const close = useEffectEvent(() => {
    if (!isModalOpen() && !workspaceKey('close')) onClose();
  });
  useEffect(() => {
    let disposed = false;
    function switchTab(event: KeyboardEvent) {
      if (!event.metaKey || !event.shiftKey || event.altKey || event.ctrlKey || isModalOpen()) return;
      if (event.code !== 'BracketLeft' && event.code !== 'BracketRight') return;
      if (workspaceKey(event.code === 'BracketLeft' ? 'previous' : 'next')) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener('keydown', switchTab, true);
    const stopWatching = watchPageFocus();
    const subscription = onCloseTabMenu(() => {
      if (!disposed) close();
    }).catch((error: unknown) => log('warn', 'recent-chats', 'Could not listen for ⌘W', String(error)));
    return () => {
      disposed = true;
      window.removeEventListener('keydown', switchTab, true);
      stopWatching();
      void subscription.then((unlisten) => unlisten?.());
    };
  }, []);
}

/** Records each chat that comes on screen; ⌘W and ⌃⇥ step back through them, ⌃⇧⇥ forward. */
export function useRecentChatNavigation(): void {
  const step = useStep();
  const mainThreadId = useAuiState((s) => s.threads.mainThreadId);
  const chatId = useAuiState((s) => findByChatId(s.threads.threadItems, s.threads.mainThreadId)?.remoteId);
  const visit = useRecentChats((s) => s.visit);
  useEffect(() => {
    if (mainThreadId) visit(chatId ?? mainThreadId, mainThreadId);
  }, [mainThreadId, chatId, visit]);

  useCloseMenu(() => step(1));
  useShortcutAction('sessions.tab-next', () => step(1));
  useShortcutAction('sessions.tab-prev', () => step(-1));
}
