/**
 * RemoteThreadListAdapter backed by the daemon chats REST API (D1/D5/D10).
 *
 * - list/fetch project each daemon Chat → RemoteThreadMetadata via the pure
 *   chat-to-thread-custom mapper (all list signals ride in `custom`).
 * - archive AND delete both map to POST /archive (no hard-delete route, D5),
 *   carrying the deleteWorktree flag the row staged on the confirm bridge (D10)
 *   before it invoked archive. Nothing is asked here: aui switches the active
 *   thread away the moment archive() is called, so a prompt at this depth ran
 *   after the user's selection had already moved.
 * - rename goes over ACP `session/set_title` on the chat's adapter connection.
 * - generateTitle is a no-op empty stream — the daemon auto-titles; enqueuing
 *   would race it (invariant 4).
 * - initialize creates the daemon chat for a __LOCALID_* thread via the
 *   new-thread coordinator and returns its id (no id-flip — aui stamps remoteId
 *   on the same entry). On first send BOTH create seams fire — our onNew AND this
 *   initialize. They are made idempotent against EACH OTHER (any ordering, not
 *   just the same-tick burst the coordinator's in-flight cache covers) via the
 *   shared per-thread controller: if onNew already created+adopted the chat the
 *   controller carries its remoteId, so initialize returns that and skips a second
 *   POST; when initialize is the creating seam it stamps the controller so a late
 *   onNew skips creating too. setRemoteId is idempotent for the same id.
 *
 * Imports ONLY RemoteThreadListAdapter and derives the rest — no other named
 * export exists at @assistant-ui/react@0.14.14.
 */
import { keptCoordinatorForks } from '@/features/chat/messages/coordinator-fork-index';
import { recentIds } from '../../recent-chats/recent-chats';
import { useLastSessionStore } from '@/store/last-session';
import { isDraftSessionId } from '@/store/layout-persist';
import type { AssistantStreamChunk } from 'assistant-stream';
import type { RemoteThreadListAdapter } from '@assistant-ui/react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { worktreeRemovalNotice } from '@qlan-ro/mainframe-client-core/sessions/worktree-removal';
import { mfToast } from '@/lib/toast';
import { listChats, getChat, archiveChat, discardChat, unarchiveChat } from '../../../lib/api/chats';
import { chatToThreadCustom } from '../view-model/chat-to-thread-custom';
import { sameData } from '../view-model/same-data';
import { isSideChat, recordSideChatsFromList } from '../../side-chat/side-chat-ids';
import { takeArchiveChoice, takeDiscard, takeLocalOnlyRemoval } from './archive-confirm-bridge';
import { sessionRows } from './session-rows';
import { sessionListEpoch, useSessionListLoadState } from './list-load-state';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { renameAcpSession } from '@/lib/daemon/acp-sessions';
import { purgeChat, scope } from '@/features/chat/outbox/outbox';
import { createForLocal } from './new-thread-coordinator';
import { chatControllerRegistry } from './chat-controller-registry';

type RemoteThreadMetadata = Awaited<ReturnType<RemoteThreadListAdapter['fetch']>>;
type RemoteThreadListResponse = Awaited<ReturnType<RemoteThreadListAdapter['list']>>;
type RemoteThreadInitializeResponse = Awaited<ReturnType<RemoteThreadListAdapter['initialize']>>;

type RemoteCustom = RemoteThreadMetadata['custom'];

/**
 * Chat → metadata, reusing the previous `custom` when the chat's projection is
 * structurally unchanged. aui shallow-memoizes each item's state, so
 * a reused `custom` keeps every untouched entry (and the sidebar row, the
 * active identity and the shell above them) referentially stable.
 */
function makeToMetadata(): {
  toMetadata: (chat: Chat, hiddenAutomationChat?: boolean) => RemoteThreadMetadata;
  retain: (ids: ReadonlySet<string>) => void;
} {
  const customs = new Map<string, RemoteCustom>();
  return {
    toMetadata(chat, hiddenAutomationChat) {
      const result = chatToThreadCustom(chat);
      // SessionCustom is a closed interface (no index signature), so it does not
      // structurally satisfy aui's `Record<string, unknown>` custom slot. The
      // canonical mapper stays aui-free by contract; widen the field here at the
      // single seam where the metadata leaves our domain. Spreading into an
      // annotated literal widens without an `as unknown` double-cast.
      const fresh: RemoteCustom = { ...result.custom, ...(hiddenAutomationChat && { hiddenAutomationChat }) };
      const previous = customs.get(chat.id);
      const custom = previous != null && sameData(previous, fresh) ? previous : fresh;
      customs.set(chat.id, custom);
      return { ...result, custom };
    },
    retain(ids) {
      for (const id of customs.keys()) if (!ids.has(id)) customs.delete(id);
    },
  };
}

async function archiveWithStagedChoice(port: number, remoteId: string): Promise<void> {
  // The ghost-chat prune (todo #346): the daemon copy is already
  // gone (discarded outside any row/aui interaction), so this delete is
  // local-state-only — never call the daemon again.
  if (takeLocalOnlyRemoval(remoteId)) return;
  // A temporary chat 409s on archive (todo #346) — the row stages a discard
  // instead of a worktree choice, and this is where that routes.
  if (takeDiscard(remoteId)) {
    await discardChat(port, remoteId);
    return;
  }
  // Absent for an archive raised outside the sidebar row (which never has a
  // worktree question to stage): keep the worktree, the safe default.
  const choice = takeArchiveChoice(remoteId);
  const { worktree } = await archiveChat(port, remoteId, choice?.deleteWorktree ?? false);
  const notice = worktreeRemovalNotice(worktree);
  if (notice) mfToast.warning(notice.title, { description: notice.body });
}

/** The chats, recording whether the latest request for them is out or failed: a superseded one says nothing. */
function makeLoadChats(port: number): (isCurrent: () => boolean) => Promise<Chat[]> {
  let latest = 0;
  return async (isCurrent) => {
    const mine = ++latest;
    if (isCurrent()) useSessionListLoadState.getState().markPending();
    const settle = (failed: boolean) => {
      if (mine === latest && isCurrent()) useSessionListLoadState.getState().setFailed(failed);
    };
    try {
      // includeTemporary: the sidebar shows temporary chats (Timer glyph,
      // no pin/tag/archive) rather than hiding them (todo #346).
      const { limit } = useSessionListLoadState.getState();
      const last = useLastSessionStore.getState().lastSessionId;
      const opened = recentIds().filter((id) => !isDraftSessionId(id));
      const keep = new Set([...opened, ...keptCoordinatorForks(getActiveDaemon().id)]);
      if (last) keep.add(last);
      const chats = await listChats(port, { includeTemporary: true, recent: limit, keep: [...keep] });
      if (mine === latest && isCurrent()) useSessionListLoadState.setState({ more: chats.length >= limit });
      settle(false);
      return chats;
    } catch (error) {
      settle(true);
      throw error;
    }
  };
}

export function makeChatsRemoteAdapter(
  port: number,
): RemoteThreadListAdapter & Required<Pick<RemoteThreadListAdapter, 'unarchive'>> {
  const { toMetadata, retain } = makeToMetadata();
  const daemonId = getActiveDaemon().id;
  const loadChats = makeLoadChats(port);
  const adapterOf = new Map<string, string>();
  return {
    async list(): Promise<RemoteThreadListResponse> {
      const held = sessionRows.takeServed();
      if (held) return { threads: held };
      const epoch = sessionListEpoch();
      const isCurrent = () => daemonId === getActiveDaemon().id && epoch === sessionListEpoch();
      const chats = await loadChats(isCurrent);
      // The one place that can tell a loaded list from a failed one (#312).
      if (!isCurrent()) return { threads: [] };
      useSessionListLoadState.getState().markLoaded();
      // The server never lists a side chat, but a parent carries its
      // `sideChatId` — record the mapping on every reload so the identity
      // guards (tab store, this adapter's own fetch below) recognize
      // it before anything tries to open it as a session (todo #344).
      recordSideChatsFromList(chats);
      adapterOf.clear();
      for (const chat of chats) adapterOf.set(chat.id, chat.adapterId);
      const threads = chats.map((chat) => toMetadata(chat, chat.automationRunId != null));
      retain(new Set(chats.map((chat) => chat.id)));
      sessionRows.replace(threads);
      return { threads };
    },
    // The daemon already persisted the metadata carried by chat.updated.
    async updateCustom() {},
    async fetch(threadId: string): Promise<RemoteThreadMetadata> {
      const chat = await getChat(port, threadId);
      // A side chat is never a session — refuse the adoption `switchToThread`
      // would otherwise perform via this exact fetch path (todo #344, UI rule 2).
      if (isSideChat(chat)) throw new Error(`Chat ${threadId} is a side chat and cannot be opened as a session`);
      adapterOf.set(chat.id, chat.adapterId);
      const row = toMetadata(chat, chat.automationRunId != null);
      sessionRows.put([row]);
      return row;
    },
    async rename(remoteId: string, newTitle: string): Promise<void> {
      await renameAcpSession(port, remoteId, newTitle, adapterOf.get(remoteId));
      sessionRows.patch(remoteId, { title: newTitle });
    },
    async archive(remoteId: string): Promise<void> {
      await archiveWithStagedChoice(port, remoteId);
      sessionRows.patch(remoteId, { status: 'archived' });
    },
    async delete(remoteId: string): Promise<void> {
      const place = scope(remoteId, port);
      await archiveWithStagedChoice(port, remoteId);
      purgeChat(remoteId, place);
      if (getActiveDaemon().id === place.worker) sessionRows.drop([remoteId]);
    },
    async unarchive(remoteId: string): Promise<void> {
      await unarchiveChat(port, remoteId);
      sessionRows.patch(remoteId, { status: 'regular' });
    },
    async initialize(threadId: string): Promise<RemoteThreadInitializeResponse> {
      // onNew may already have created + adopted the chat (it ran first and
      // settled — the coordinator's draft is gone, so re-creating would throw).
      // The controller is the durable record: reuse its id instead.
      const controller = chatControllerRegistry.getOrCreate(threadId, port);
      if (controller.hasRemoteId()) {
        return { remoteId: controller.getDaemonId(), externalId: undefined };
      }
      const { remoteId } = await createForLocal(threadId, port);
      // Stamp the controller so a LATER onNew sees the id and skips creating,
      // and key it under the remote id for the first-send handoff.
      chatControllerRegistry.adopt(controller, remoteId);
      return { remoteId, externalId: undefined };
    },
    generateTitle(): Promise<ReadableStream<AssistantStreamChunk>> {
      // Never enqueue — the daemon auto-titles; an empty stream satisfies aui.
      return Promise.resolve(new ReadableStream<AssistantStreamChunk>({ start: (stream) => stream.close() }));
    },
  };
}
