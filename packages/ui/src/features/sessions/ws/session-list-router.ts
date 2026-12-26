import { releaseSubagentHistory } from '@/features/chat/messages/turn/subagent-history-store';
/**
 * SessionListRouter — maps daemon WS chat events to sessions-list actions.
 *
 * An event that only names a chat has that chat read again; no event reads the
 * whole list. Metadata updates patch the loaded row.
 * chat.ended → read again. An archived or ended chat is still there, and only
 *   the daemon knows which are gone for good.
 * chat.prDetected → read again. The Summary PR row, the session-row PR glyph and
 *   the "has PR" filter all read custom.detectedPrs off the list projection, so
 *   only a read makes a live-detected PR visible. The event is subscriber-
 *   gated — it arrives only for the chat the user has open — so background
 *   sessions keep relying on the daemon's rescan when their chat is loaded.
 * chat.notification / waiting-or-terminal chat.updated → markUnread. A gate
 *   raised on any chat arrives as chat.updated with displayStatus 'waiting'
 *   (the daemon re-broadcasts the enriched chat on every gate raise), so the
 *   badge needs no dedicated permission frame; gate resolution likewise
 *   re-carries displayStatus via chat.updated. A chat.notification
 *   carrying kind 'attention_request' (Claude's PushNotification tool)
 *   additionally raises an OS notification via onOsNotify; the other kinds
 *   keep their unread-only behavior.
 * background_task.started / .updated / .ended → read again. A background-only
 *   window (only a subagent running, no foreground turn) never emits
 *   chat.updated, so without this the sidebar badge freezes at idle even
 *   though the daemon's displayStatus is already "working" (D1).
 *
 * The class is dependency-injected (onChatsNamed / onChatUpdated / onMarkUnread) so
 * it is testable with no React or zustand. useSessionListRouter (a sibling hook)
 * wires it to the live runtime, unread store, and daemon WS — call it once under
 * <AssistantRuntimeProvider>.
 */
import { chatsNamedBy, sessionAttentionId, isSideChat } from '@qlan-ro/mainframe-client-core/side-band/session-events';
import { disclosureStore } from '@/features/chat/messages/turn/disclosure-store';
import { takeStash } from '@/features/chat/runtime/draft-stash';
import { chatExists } from '@/lib/api/chats';
import { purgeChat, scope } from '@/features/chat/outbox/outbox';
import { dropDiffComments } from '@/features/chat/tools/bodies/kept-diff-comments';
import { useLayoutStore } from '@/store/layout';
import type { Chat, DaemonEvent } from '@qlan-ro/mainframe-types';
import type { DaemonWsClient } from '../../../lib/daemon/ws-client';
import { isRegisteredSideChatId } from '../../side-chat/side-chat-ids';

export interface SessionListRouterDeps {
  /** These chats changed, or are gone. */
  onChatsNamed: (ids: string[]) => void;

  onMarkUnread: (chatId: string) => void;
  onChatUpdated: (chat: Chat) => void;
  /**
   * OS-notification handler for attention requests. Fires once per connected
   * client and is deliberately NOT deduped here — the daemon already deduped at
   * the source (plan D8), so a second raise here would only drop legitimate ones.
   */
  onOsNotify?: (title: string, body: string) => void;
}

export interface SessionListRouterHandle {
  dispose: () => void;
}

export class SessionListRouter {
  private readonly unsubscribe: () => void;
  private disposed = false;

  constructor(
    ws: DaemonWsClient,
    private readonly deps: SessionListRouterDeps,
  ) {
    this.unsubscribe = ws.onEvent((event: DaemonEvent) => this.route(event));
  }

  private async forgetDeleted(chat: string) {
    const place = scope(chat);
    try {
      if ((await chatExists(chat)) !== false) return;
      purgeChat(chat, place);
      if (this.disposed) return;
      takeStash(chat);
      dropDiffComments(chat);
    } catch (error) {
      console.warn('[sessions] could not check a session', { chat, error });
    }
  }

  private route(event: DaemonEvent): void {
    if (this.disposed) return;
    switch (event.type) {
      case 'chat.ended':
        void this.forgetDeleted(event.chatId);
        disclosureStore.clearAutomaticChat(event.chatId);
        releaseSubagentHistory(event.chatId);
        useLayoutStore.getState().endSessions([event.chatId]);
        this.deps.onChatsNamed([event.chatId]);
        return;

      case 'chat.updated':
        if (event.chat.status === 'archived') {
          disclosureStore.clearAutomaticChat(event.chat.id);
          releaseSubagentHistory(event.chat.id);
        }
        this.deps.onChatUpdated(event.chat);
        if (isSideChat(event.chat) && event.reason === 'completed') this.deps.onMarkUnread(event.chat.id);
        else this.markAttention(event);
        return;

      case 'chat.notification':
        if (event.kind === 'attention_request') this.deps.onOsNotify?.(event.title, event.body);
        this.markAttention(event);
        return;

      default: {
        const ids = chatsNamedBy(event);
        if (ids.length > 0) this.deps.onChatsNamed(ids);
      }
    }
  }

  private markAttention(event: DaemonEvent): void {
    const id = sessionAttentionId(event, isRegisteredSideChatId);
    if (id) this.deps.onMarkUnread(id);
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribe();
  }
}

/**
 * Construct a SessionListRouter wired to a daemon WS client. Returns a small
 * handle ({ dispose }) so the React glue (useSessionListRouter) can tear it down
 * on unmount without depending on the concrete class shape.
 */
export function createSessionListRouter(ws: DaemonWsClient, deps: SessionListRouterDeps): SessionListRouterHandle {
  return new SessionListRouter(ws, deps);
}
