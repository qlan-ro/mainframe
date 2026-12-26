import { markFailuresSeen } from '../seen-failures';
/**
 * useSessionListRouter — React glue around SessionListRouter (Task 7.3).
 *
 * Must run UNDER <AssistantRuntimeProvider> so it can reach the live thread
 * list + active thread. Applies the cross-cutting list side-effects (fix B9):
 *
 *   chat.created / chat.ended           → read that chat again
 *   chat.updated                        → update the matching row
 *   chat.notification / permission(notify) → unread.markUnread()
 *   chat.notification (attention_request)  → host.notify() (OS banner)
 *   socket (re)connected                → threads.reload() (what moved while
 *                                          it was down was never sent), and
 *                                          unread.markUnread() for what ended or
 *                                          began to wait; a boot connect waits
 *                                          for the list to load
 *
 * On every active-thread change it also: clears the active chat's unread, adopts
 * the freshly created remote session when the first send strands the selection
 * on the local draft (todo #210), and falls back to the most-recently-updated
 * non-archived thread (desktop parity, preferring the projects the sidebar
 * shows) when the active chat was archived out from under us (blank surface
 * if none remain). A chat that was archived already was opened to be read: it
 * stays, whoever opened it.
 *
 * On boot it auto-opens the most-recently-updated session ONCE (desktop parity,
 * renderer `useAppInit`), so the app never starts on the empty new-thread picker
 * when sessions exist. Fires only while the user is still on the boot draft —
 * never yanks them off a thread they opened or a new chat they started.
 */
import { fullReloads, lendNamedRead } from './refresh-chats';
import { sessionUpdates } from './update-session';
import { useEffect, useMemo, useRef } from 'react';
import { useAui, useAuiState } from '@assistant-ui/react';
import { useDaemonPort } from '../runtime/daemon-port-context';
import { useThreadItems } from '../runtime/use-thread-items';
import { chatControllerRegistry } from '../runtime/chat-controller-registry';
import type { Chat } from '@qlan-ro/mainframe-types';
import { daemonWs } from '../../../lib/daemon/ws-client';
import { getHost } from '../../../lib/host';
import { useUnreadStore } from '../../../store/unread-store';
import { useMountedConversations } from '../../workspace-chat/mounted-conversations';
import { getActiveDaemon } from '../../../lib/daemon/active-daemon';
import { attentionSession } from '../../projects/consults/consult-chats';
import { useIsConnected } from '../../../app/ConnectionStatusContext';
import { useSidebarPrefs } from '../../../store/sidebar-prefs';
import { useLayoutStore } from '../../../store/layout';
import { isDraftSessionId } from '../../../store/layout-persist';
import { useLastSessionStore } from '../../../store/last-session';
import { useColumnGuest } from '../new-thread/column-guest';
import { useDraftCarry } from '../new-thread/draft-carry';
import { useIsNewThreadSwitchPending } from '../new-thread/new-thread-switch-pending';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import { threadItemsToSessionItems } from '../view-model/chat-to-thread-custom';
import { pickArchiveFallback } from '../view-model/session-fallback';
import { reconcileDraftHandoff } from './reconcile-draft-handoff';
import { createSessionListRouter } from './session-list-router';
import { useGhostChatPrune } from './use-ghost-chat-prune';
import { useHeldQueuePrune } from './use-held-queue-prune';
import { useSavedWorkspacePrune } from './use-saved-workspace-prune';
import { useBootAutoSelect } from './use-boot-auto-select';

const ALL: ReadonlySet<string> = new Set();

/** Persist the newly-active session (boot restore + per-project + workspace layout). */
function rememberActiveSession(active: SessionItem | undefined): void {
  if (active?.remoteId == null) return;
  useLastSessionStore.getState().setLastSessionId(active.remoteId);
  if (active.custom?.projectId != null) {
    useLastSessionStore.getState().setLastForProject(active.custom.projectId, active.remoteId);
  }
  // Follow the active session with its remembered workspace layout, keyed by the
  // stable daemon chat id. This function only runs for a real (non-draft) active
  // item — the draft's own layout key is set in the caller's draft branch instead.
  useLayoutStore.getState().setActiveSession(active.remoteId);
}

/** An archived session brings its own workspace, and is not what the next start opens. */
function showArchived(chatId: string, lastActive: { current: string | null }): void {
  lastActive.current = null;
  if (useLayoutStore.getState().activeSessionId !== chatId) useLayoutStore.getState().setActiveSession(chatId);
}

/** Desktop parity: the last-used (else most-recent) live session, from a project the sidebar shows if there is one. */
function archiveFallback(items: readonly SessionItem[]): string | null {
  const { hiddenProjects } = useSidebarPrefs.getState();
  const { lastSessionId } = useLastSessionStore.getState();
  const shown = items.filter((item) => item.custom.noProject || !hiddenProjects.includes(item.custom.projectId));
  return pickArchiveFallback(shown, ALL, lastSessionId) ?? pickArchiveFallback(items, ALL, lastSessionId);
}

/** Opening a chat reads it, except while its worker is offline: then it is read once the worker is back. */
function useReadWhileViewed(items: readonly SessionItem[], mainThreadId: string | null, inTabs: ReadonlySet<string>) {
  const connected = useIsConnected();
  const remoteId = items.find((item) => item.id === mainThreadId)?.remoteId;
  useEffect(() => {
    if (!connected) return;
    const { clearUnread } = useUnreadStore.getState();
    const viewed = new Set([...(remoteId && mainThreadId ? [mainThreadId, remoteId] : []), ...inTabs]);
    for (const id of viewed) clearUnread(id);
    markFailuresSeen(items, viewed);
  }, [connected, mainThreadId, remoteId, inTabs, items]);
}

export function useSessionListRouter(): void {
  // First: the boot selection below yields to a draft brought from another daemon.
  useDraftCarry();
  // The `threads` SCOPE, not the client: `useAui()` returns a fresh client on
  // every main-thread switch, and the WS wiring below must outlive those.
  const threads = useAui().threads;
  const port = useDaemonPort();
  const mainThreadId = useAuiState((s) => s.threads.mainThreadId);
  // Select the stable store-scope threadItems array; project to SessionItem[]
  // outside the selector (a fresh array would loop useAuiState's Object.is).
  const threadItems = useThreadItems();
  const items = useMemo(() => threadItemsToSessionItems(threadItems), [threadItems]);
  // A user-initiated New switch in flight (todo #375) — the automatic
  // selections below must yield to it rather than race and cancel it.
  const newThreadSwitchPending = useIsNewThreadSwitchPending();

  // Keep a ref so the router callback (created once in the [threads] effect) can
  // read the current active thread id without closing over a stale value.
  // A chat showing in a workspace tab counts as viewed too: it joins the
  // suppression set and clears its dot. A tab behind another badges normally.
  const viewedInTabs = useMountedConversations((s) => s.viewed);
  // The open session is not in view while a guest has its column.
  const viewedId = useColumnGuest() ? null : mainThreadId;
  const activeChatIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const active = viewedId == null ? undefined : items.find((t) => t.id === viewedId);
    activeChatIdsRef.current = new Set(
      [viewedId ?? undefined, active?.id, active?.remoteId, ...viewedInTabs].filter((id): id is string => id != null),
    );
  }, [items, viewedId, viewedInTabs]);
  useReadWhileViewed(items, viewedId, viewedInTabs);

  const flushUpdates = useRef<(() => void) | null>(null);

  // Static WS → list wiring; created once, disposed on unmount.
  useEffect(() => {
    const reloads = fullReloads(threads);
    const markUnread = (id: string) => {
      // Skip marking unread when the notification is for the active thread —
      // the active-thread effect already clears unread on focus, so marking
      // it here would leave a stale dot until the next thread switch.
      if (activeChatIdsRef.current.has(id)) return;
      const session = attentionSession(getActiveDaemon().id, id);
      if (session && !activeChatIdsRef.current.has(session)) useUnreadStore.getState().markUnread(session);
    };
    const updates = sessionUpdates(threads, port, reloads.run, markUnread);
    const takeBackNamedRead = lendNamedRead(updates.named);
    flushUpdates.current = updates.flush;
    const router = createSessionListRouter(daemonWs, {
      onChatsNamed: (ids) => void updates.named(ids),
      onChatUpdated: (chat: Chat) => {
        chatControllerRegistry.get(chat.id)?.observeChat(chat);
        updates.receive(chat);
      },
      onMarkUnread: markUnread,
      // Deliberately outside the active-thread guard onMarkUnread uses: Claude
      // asked for the user's attention, and the user may be looking at another
      // app entirely even when this session is the one on screen.
      onOsNotify: (title, body) => {
        void getHost()
          .notify(title, body)
          .catch((err: unknown) => console.warn('[sessions/useSessionListRouter] notify failed', err));
      },
    });
    // Events are not replayed: a gate opened, a run ended or a chat created while
    // the socket was down reaches the list only by asking again.
    // At boot the socket can open while the runtime's own first load is running, whose
    // answer may be older than the socket. Reloading at once would discard that answer,
    // leaving no list if the second request fails, so it waits for the load to settle.
    let connected = daemonWs.connected;
    const unsubscribeConnection = daemonWs.subscribeConnection(() => {
      if (connected === daemonWs.connected) return;
      connected = daemonWs.connected;
      if (connected) updates.reconnect();
    });
    return () => {
      reloads.dispose();
      takeBackNamedRead();
      flushUpdates.current = null;
      unsubscribeConnection();
      updates.dispose();
      router.dispose();
    };
    // The scope's identity survives a thread switch (the client's does not), so
    // the router keeps its created-once/disposed-on-unmount property — and the
    // debounce state above survives with it. Re-running here on every switch
    // would drop a queued trailing reload, stranding the list on stale metadata
    // until the next event.
  }, [threads, port]);

  const isLoading = useAuiState((s) => s.threads.isLoading);
  useBootAutoSelect(items, mainThreadId, threads, newThreadSwitchPending, isLoading);
  useEffect(() => {
    if (!isLoading) flushUpdates.current?.();
  }, [isLoading, threads]);

  // Active-thread side-effects: what to restore next time and the archived-active fallback. `lastActiveRef` dedupes the once-per-activation work;
  // `prevRealActiveRef` remembers the last non-draft thread so an archive-induced
  // bump onto an empty draft (redirect) is told apart from a deliberate New (stay).
  const lastActiveRef = useRef<string | null>(null);
  const prevRealActiveRef = useRef<string | null>(null);
  /** The thread on screen, once it was seen there not archived. */
  const seenLiveRef = useRef<string | null>(null);
  useEffect(() => {
    if (mainThreadId == null) return;
    const active = items.find((t) => t.id === mainThreadId);
    if (seenLiveRef.current !== mainThreadId) seenLiveRef.current = null;

    const fallback = () => archiveFallback(items);

    if (active?.remoteId == null) {
      // Recover selection if only the remote-keyed item has list metadata.
      const draftRemoteId = threadItems.find((t) => t.id === mainThreadId)?.remoteId;
      if (draftRemoteId != null && items.some((t) => t.id === draftRemoteId)) {
        // Carry the draft's arrangement onto the real chat id before switching, so
        // the handoff cannot re-seed chat-only (adoptSession is itself re-entrant-safe).
        useLayoutStore.getState().adoptSession(mainThreadId, draftRemoteId);
        // A user-initiated New may still be switching away from THIS exact
        // draft right now (todo #375) — re-key the layout above, but leave the
        // switch itself alone, or this handoff's switchToThread would cancel
        // it out from under the user. Re-evaluated once the claim releases
        // (newThreadSwitchPending is an effect dep).
        if (!newThreadSwitchPending) void threads.switchToThread(draftRemoteId);
        return;
      }

      // Layout follows the draft (todo #354): give it its own key so a surface
      // toggle made while composing never writes through to the previously
      // active chat. Guarded on activeSessionId so the effect's frequent
      // re-runs stay a no-op after the first. lastActiveRef must move too, or
      // reactivating the left session later short-circuits before
      // rememberActiveSession ever restores its layout.
      if (isDraftSessionId(mainThreadId) && useLayoutStore.getState().activeSessionId !== mainThreadId) {
        useLayoutStore.getState().setActiveSession(mainThreadId);
        lastActiveRef.current = mainThreadId;
      }

      // See reconcileDraftHandoff for the deliberate-New-vs-involuntary-bump split.
      // Skipped (not just its switch) while a New is pending: consuming
      // prevRealActiveRef here would lose the reconciliation once the claim
      // releases and this effect re-runs (todo #375).
      if (!newThreadSwitchPending) {
        const handoffTarget = reconcileDraftHandoff(prevRealActiveRef, items, fallback);
        if (handoffTarget != null) threads.switchToThread(handoffTarget);
      }
      return;
    }

    // One that was archived when it came on screen was opened to be read, and stays.
    // One archived while on screen gives way like a bumped draft, unless a New is
    // still pending (todo #375), which must not be raced by this fallback either.
    if (active.status === 'archived') {
      if (seenLiveRef.current === null) return showArchived(active.remoteId, lastActiveRef);
      if (newThreadSwitchPending) return;
      const target = fallback();
      if (target != null) threads.switchToThread(target);
      return;
    }

    prevRealActiveRef.current = seenLiveRef.current = mainThreadId;
    if (active.remoteId === lastActiveRef.current) return;
    lastActiveRef.current = active.remoteId;
    if (mainThreadId !== active.remoteId) useLayoutStore.getState().adoptSession(mainThreadId, active.remoteId);

    rememberActiveSession(active);
  }, [mainThreadId, items, threadItems, threads, newThreadSwitchPending]);

  // Ghost-chat prune (todo #346) — see use-ghost-chat-prune.ts.
  useGhostChatPrune(items, threads);

  // Held messages of sessions removed while this client was away.
  useHeldQueuePrune();
  useSavedWorkspacePrune(port);
}
