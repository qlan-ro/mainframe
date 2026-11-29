import { releaseSubagentHistory } from '@/features/chat/messages/turn/subagent-history-store';
/**
 * SessionListRouter — maps daemon WS chat events to sessions-list actions.
 *
 * chat.created / chat.ended (archive signal) / chat.updated → reload() re-runs
 *   adapter.list(). reload() is idempotent + dedups by chat id, so two-window
 *   ordering stays drift-free (spec §11). chat.updated reloads rather than
 *   surgically patching custom because @assistant-ui/react@0.14.14 exposes no
 *   mutate-one-thread API (D6 deviation — see plan Phase 7 header).
 * chat.prDetected → reload. The Summary PR row, the session-row PR glyph and
 *   the "has PR" filter all read custom.detectedPrs off the list projection, so
 *   only a reload makes a live-detected PR visible. The event is subscriber-
 *   gated — it arrives only for the chat the user has open — so background
 *   sessions keep relying on the daemon's rescan when their chat is loaded.
 * chat.notification / waiting-or-terminal chat.updated → markUnread. A gate
 *   raised on any chat arrives as chat.updated with displayStatus 'waiting'
 *   (the daemon re-broadcasts the enriched chat on every gate raise), so the
 *   badge needs no dedicated permission frame; gate resolution likewise
 *   re-carries displayStatus via chat.updated → reload. A chat.notification
 *   carrying kind 'attention_request' (Claude's PushNotification tool)
 *   additionally raises an OS notification via onOsNotify; the other kinds
 *   keep their unread-only behavior.
 * background_task.started / .updated / .ended → reload. A background-only
 *   window (only a subagent running, no foreground turn) never emits
 *   chat.updated, so without this the sidebar badge freezes at idle even
 *   though the daemon's displayStatus is already "working" (D1).
 *
 * The class is dependency-injected (onReload / onChatUpdated / onMarkUnread) so
 * it is testable with no React or zustand. useSessionListRouter (a sibling hook)
 * wires it to the live runtime, unread store, and daemon WS — call it once under
 * <AssistantRuntimeProvider>.
 */
import { disclosureStore } from '@/features/chat/messages/turn/disclosure-store';
import { useHeldQueue } from '@/features/chat/composer/queue/held-queue-store';
import { dropUnsentOf } from '@/features/chat/composer/unsent/unsent-store';
import type { Chat, DaemonEvent } from '@qlan-ro/mainframe-types';
import type { DaemonWsClient } from '../../../lib/daemon/ws-client';
import { isRegisteredSideChatId, isSideChat } from '../../side-chat/side-chat-ids';

export interface SessionListRouterDeps {
  onReload: () => void;
  onMarkUnread: (chatId: string) => void;
  /**
   * chat.updated handler. Optional; when omitted, chat.updated falls back to
   * onReload (the corrected contract still reloads — see the D6 deviation).
   */
  onChatUpdated?: (chat: Chat) => void;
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

function chatUpdatedNeedsAttention(event: Extract<DaemonEvent, { type: 'chat.updated' }>): boolean {
  return event.chat.displayStatus === 'waiting' || event.reason === 'completed' || event.reason === 'error';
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

  private route(event: DaemonEvent): void {
    if (this.disposed) return;
    switch (event.type) {
      case 'chat.ended':
        // Deleted or closed: nothing it held may outlive it.
        useHeldQueue.getState().clearChat(event.chatId);
        dropUnsentOf(event.chatId);
        disclosureStore.clearAutomaticChat(event.chatId);
        releaseSubagentHistory(event.chatId);
        this.deps.onReload();
        return;

      case 'delegated_task.updated':
      case 'chat.created':
        this.deps.onReload();
        return;

      case 'chat.prDetected':
        this.deps.onReload();
        return;

      case 'chat.updated':
        if (event.chat.status === 'archived') {
          disclosureStore.clearAutomaticChat(event.chat.id);
          releaseSubagentHistory(event.chat.id);
        }
        if (this.deps.onChatUpdated) {
          this.deps.onChatUpdated(event.chat);
        } else {
          this.deps.onReload();
        }
        // A side chat is never a session — it has no unread badge to raise
        // (todo #344). It still reloads above, so the parent's own
        // `sideChatId`/`sideChatWaiting` projection stays current.
        if (!isSideChat(event.chat) && chatUpdatedNeedsAttention(event)) this.deps.onMarkUnread(event.chat.id);
        return;

      case 'chat.notification':
        if (event.kind === 'attention_request') this.deps.onOsNotify?.(event.title, event.body);
        // Same exclusion as chat.updated above; this event carries only the
        // id, so the registry (not the Chat's own fields) is what's checked.
        if (!isRegisteredSideChatId(event.chatId)) this.deps.onMarkUnread(event.chatId);
        return;

      case 'background_task.started':
      case 'background_task.updated':
      case 'background_task.ended':
        this.deps.onReload();
        return;

      default:
        return;
    }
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
