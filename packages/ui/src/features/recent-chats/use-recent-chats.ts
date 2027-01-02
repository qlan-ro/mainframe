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
import { getHost, useHost } from '@/lib/host';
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

/** Listens to one item of the native menu for as long as the caller is on screen. */
function useMenuItem<T extends unknown[]>(
  listen: (run: (...args: T) => void) => Promise<() => void>,
  run: (...args: T) => void,
) {
  const latest = useEffectEvent(run);
  useEffect(() => {
    let disposed = false;
    const subscription = listen((...args) => {
      if (!disposed) latest(...args);
    }).catch((error: unknown) => getHost().log('warn', 'recent-chats', 'Could not listen to the menu', String(error)));
    return () => {
      disposed = true;
      void subscription.then((unlisten) => unlisten?.());
    };
  }, [listen]);
}

/** ⌘W and, over a web page, ⇧⌘[ and ⇧⌘] are native menu items, so they arrive as events and not as keys. */
function useTabKeys(onClose: () => void): void {
  const { menu } = useHost();
  useMenuItem(menu.onCloseTab, () => {
    if (!isModalOpen() && !workspaceKey('close')) onClose();
  });
  useMenuItem(menu.onWorkspaceTab, (to) => {
    if (!isModalOpen()) workspaceKey(to);
  });
  useEffect(() => {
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
    return () => {
      window.removeEventListener('keydown', switchTab, true);
      stopWatching();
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

  useTabKeys(() => step(1));
  useShortcutAction('sessions.tab-next', () => step(1));
  useShortcutAction('sessions.tab-prev', () => step(-1));
}
