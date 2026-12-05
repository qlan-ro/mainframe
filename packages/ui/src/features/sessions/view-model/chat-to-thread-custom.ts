/**
 * Canonical type definitions for the sessions sidebar view-model, plus the
 * pure Chat → RemoteThreadMetadata projection.
 *
 * SessionItem and SessionCustom are defined ONCE here. All other phases import
 * from this file. No other file re-declares them.
 *
 * unread is NOT a field of SessionCustom. It is client-only store state
 * injected at call sites (`isSessionUnread`). This keeps the mapper
 * side-effect-free.
 *
 * The return type satisfies RemoteThreadMetadata (from @assistant-ui/react)
 * at the call site; we do not import it here to keep this module aui-free.
 */
import type { Chat } from '@qlan-ro/mainframe-types';

export interface SessionCustom {
  projectId: string;
  adapterId: string;
  model?: string;
  /** The agent CLI's own session id (Claude/Codex `--resume` id), if the session has started. */
  vendorSessionId?: string;
  tags: string[];
  pinned: boolean;
  status: Chat['status'];
  /** Always present — defaults to 'idle'. NonNullable<Chat['displayStatus']>. */
  displayStatus: NonNullable<Chat['displayStatus']>;
  /** True only when displayStatus === 'waiting'. List-level pending badge (D8). */
  hasPending: boolean;
  detectedPrs: NonNullable<Chat['detectedPrs']>;
  worktreePath?: string;
  worktreeMissing: boolean;
  /** True when the CLI's transcript file for this session was deleted from disk. */
  transcriptMissing: boolean;
  /** Worktree branch — read by the shell MainToolbar identity (additive). */
  branchName?: string;
  baseBranch?: string;
  /**
   * Fixed at creation. Excluded from default listings; never pinned, tagged
   * or archived. The sidebar's temporary glyph and any "include temporary"
   * view key off this — never an adapter id (todo #346).
   */
  temporary: boolean;
  /**
   * True when the chat has no real project (the daemon's hidden scratch
   * project). Consumers render `NoProjectLabel` instead of a project name or
   * `ProjectAvatar`, and grouping lifts these chats into a trailing "No
   * project" section rather than a per-project or ghost section (todo #346).
   */
  noProject: boolean;
  createdAt?: number;
  updatedAt: number;
  /** The chat this one was forked from, or absent/null for a chat with no parent (todo #343). */
  parentChatId?: string | null;
  /**
   * True when the chat's effective working directory (worktree or project
   * path) is gone from disk. Optional so existing fixtures built outside
   * `chatToThreadCustom` keep compiling; `chatToThreadCustom` always sets it,
   * defaulting to `false`. Read via `?? false`.
   */
  directoryMissing?: boolean;
  /**
   * The main turn only — NOT `displayStatus === 'working'`, which live
   * background tasks also set. Same optionality note as `directoryMissing`.
   */
  isRunning?: boolean;
  /**
   * The id of this chat's side chat (todo #344), or absent/null for none.
   * Never a session in its own right — the UI learns which side chat a parent
   * has from this field, projected straight off the REST list/fetch.
   */
  sideChatId?: string | null;
  /**
   * True when this chat's side chat has a pending permission or question.
   * `hasPending` above stays this chat's OWN value (fork-availability reads
   * it), so the row's status ORs this in separately (see `sessionStatus`).
   */
  sideChatWaiting?: boolean;
  /** The chat whose agent created this one (orchestration MCP server); absent for the user's own. */
  createdByChatId?: string;
  /** Set on a delegated child (a task chat): its task. Task chats have no sidebar row and never count as forks. */
  delegation?: Chat['delegation'];
  hiddenAutomationChat?: boolean;
  /** A task chat anywhere below this chat waits on a gate — ORed into the badge like `sideChatWaiting`. */
  delegatedWaiting?: boolean;
  /** Messages the daemon holds for this chat until its turn ends. */
  agentOutbox?: NonNullable<Chat['agentOutbox']>;
}

export interface SessionItem {
  id: string;
  remoteId?: string;
  title?: string;
  /** 'regular' for all non-archived chats; 'archived' for archived ones. */
  status: 'regular' | 'archived';
  custom: SessionCustom;
}

export interface ThreadCustomResult {
  status: 'regular' | 'archived';
  remoteId: string;
  externalId: undefined;
  title?: string;
  custom: SessionCustom;
}

export function chatToThreadCustom(chat: Chat): ThreadCustomResult {
  const displayStatus: NonNullable<Chat['displayStatus']> = chat.displayStatus ?? 'idle';
  const custom: SessionCustom = {
    projectId: chat.projectId,
    adapterId: chat.adapterId,
    model: chat.model,
    vendorSessionId: chat.claudeSessionId,
    tags: chat.tags ?? [],
    pinned: chat.pinned ?? false,
    status: chat.status,
    displayStatus,
    hasPending: displayStatus === 'waiting',
    detectedPrs: chat.detectedPrs ?? [],
    worktreePath: chat.worktreePath,
    worktreeMissing: chat.worktreeMissing ?? false,
    transcriptMissing: chat.transcriptMissing ?? false,
    branchName: chat.branchName,
    baseBranch: chat.baseBranch,
    temporary: chat.temporary,
    noProject: chat.noProject,
    createdAt: new Date(chat.createdAt).getTime(),
    updatedAt: new Date(chat.updatedAt).getTime(),
    parentChatId: chat.parentChatId,
    directoryMissing: chat.directoryMissing ?? false,
    isRunning: chat.isRunning ?? false,
    sideChatId: chat.sideChatId,
    sideChatWaiting: chat.sideChatWaiting ?? false,
    createdByChatId: chat.createdByChatId,
    delegation: chat.delegation,
    delegatedWaiting: chat.delegatedWaiting ?? false,
    agentOutbox: chat.agentOutbox ?? [],
  };
  return {
    status: chat.status === 'archived' ? 'archived' : 'regular',
    remoteId: chat.id,
    externalId: undefined,
    title: chat.title,
    custom,
  };
}

/**
 * Canonical assistant-ui thread-entry → SessionItem seam.
 *
 * assistant-ui exposes the thread list through the store-scope `ThreadsState`
 * (`useAuiState((s) => s.threads)`), whose `threadItems` is an ordered array of
 * `{ id, remoteId, status, title?, custom? }` entries. That array holds BOTH
 * regular and archived threads — aui separates the two only in its `threadIds` /
 * `archivedThreadIds` id buckets — which is why `regularThreadItemsToSessionItems`
 * and `archivedThreadItemsToSessionItems` both exist.
 *
 * `custom` is typed `Record<string, unknown>`. Our chatToThreadCustom projection
 * always writes a SessionCustom into that slot (see chats-remote-adapter), so the
 * narrowing is sound. This module is the ONE place we narrow `custom` and the ONE
 * place that maps a thread entry to a SessionItem.
 *
 * The structural type below mirrors the real `@assistant-ui/core` shape (verified
 * against core@0.2.10) WITHOUT importing aui, keeping this module dependency-free;
 * the live aui state is assignable to it.
 */
export interface ThreadListEntry {
  id: string;
  remoteId?: string;
  title?: string;
  status: string;
  custom?: Record<string, unknown> | undefined;
}

/**
 * The single narrowing of the aui-boundary `custom` to our SessionCustom.
 * Callers filter out custom-less entries (the transient new/draft thread carries
 * no `custom`), so a defined `Record<string, unknown>` is the only input here.
 */
function narrowSessionCustom(custom: Record<string, unknown>): SessionCustom {
  return custom as unknown as SessionCustom;
}

/**
 * Narrow a thread-list item's boundary `custom` to SessionCustom, or undefined
 * for the custom-less new/draft thread. Internal — active-item reads go through
 * activeSessionCustom below, which also resolves the freshest entry.
 */
function sessionCustomOf(custom: Record<string, unknown> | undefined): SessionCustom | undefined {
  return custom == null ? undefined : narrowSessionCustom(custom);
}

/**
 * Freshest custom for the ACTIVE thread-list item.
 *
 * A thread created this app-run keeps its `__LOCALID_*` mapping id for life
 * (no id-flip), but aui's `threads.reload()` re-derives custom only under a
 * NEW entry keyed by the remoteId — the `__LOCALID_*` entry's custom is never
 * written again. Reading `s.threadListItem.custom` alone therefore goes
 * permanently stale on such threads (e.g. a worktree join never reaches the
 * toolbar). Prefer the remoteId-keyed list entry, which every reload refreshes.
 */
export function activeSessionCustom(
  item: ThreadListEntry | undefined,
  threadItems: readonly ThreadListEntry[],
): SessionCustom | undefined {
  if (!item) return undefined;
  const fresh = item.remoteId == null ? undefined : threadItems.find((t) => t.id === item.remoteId);
  return sessionCustomOf(fresh?.custom ?? item.custom);
}

/** A thread entry that carries a materialized `custom` (i.e. a real session). */
type SessionThreadEntry = ThreadListEntry & { custom: Record<string, unknown> };

/**
 * True only for entries backed by a daemon chat. The native thread list ALWAYS
 * contains the transient new/draft thread (id `__LOCALID_*`, status 'new') which
 * has no `custom` because no chat exists yet; it is not a session list row.
 * Dropping it here is the single source that guarantees every emitted SessionItem
 * has a real SessionCustom, so all downstream `.custom.X` accesses are safe.
 */
function hasSessionCustom(entry: ThreadListEntry): entry is SessionThreadEntry {
  return entry.custom != null;
}

/**
 * The last SessionItem built per `custom`. The chats adapter keeps an
 * unchanged chat's `custom` across list reloads, so keying on it hands the same
 * SessionItem back until the entry really moves — memoized rows and every
 * projection over the list stay put while a background chat churns.
 */
const sessionItemCache = new WeakMap<object, SessionItem>();

/** Map one aui thread-list entry to a SessionItem (status + custom narrowed once). */
function threadEntryToSessionItem(entry: SessionThreadEntry): SessionItem {
  const status = entry.status === 'archived' ? 'archived' : 'regular';
  const title = entry.title ?? undefined;
  const cached = sessionItemCache.get(entry.custom);
  if (
    cached != null &&
    cached.id === entry.id &&
    cached.remoteId === entry.remoteId &&
    cached.title === title &&
    cached.status === status
  )
    return cached;
  const item: SessionItem = {
    id: entry.id,
    remoteId: entry.remoteId,
    title,
    status,
    custom: narrowSessionCustom(entry.custom),
  };
  sessionItemCache.set(entry.custom, item);
  return item;
}

/**
 * Project an already-ordered array of thread entries (the store-scope
 * `s.threads.threadItems`) to SessionItem[]. Drops the custom-less new/draft
 * thread before mapping.
 *
 * NOTE: the store-scope `s.threads.threadItems` is the FULL thread map — it
 * contains BOTH regular and archived threads (aui splits them only into the
 * `threadIds` / `archivedThreadIds` id buckets, never in `threadItems`). So this
 * projection includes archived sessions; callers that want the visible list
 * (which must exclude archived) use `regularThreadItemsToSessionItems` instead.
 * Callers that need archived visibility (e.g. the archived-active fallback in
 * use-session-list-router) keep using this one.
 */
export function threadItemsToSessionItems(entries: readonly ThreadListEntry[]): SessionItem[] {
  return entries.filter(hasSessionCustom).map(threadEntryToSessionItem);
}

/**
 * Regular (non-archived) sessions only — the source for the sidebar list and any
 * project/attention aggregation over the visible set. Archived sessions live in
 * the ArchivedSessionsDialog, never the main list; including them here is the
 * archived-leak bug that surfaces when projecting the full store-scope
 * `threadItems` array, which carries both buckets.
 */
export function regularThreadItemsToSessionItems(entries: readonly ThreadListEntry[]): SessionItem[] {
  return entries
    .filter(hasSessionCustom)
    .filter((entry) => entry.status !== 'archived')
    .map(threadEntryToSessionItem);
}

/**
 * Archived sessions only — the source for the ArchivedSessionsDialog, and the
 * exact complement of regularThreadItemsToSessionItems. It filters on the
 * entry's own status rather than intersecting the `archivedThreadIds` bucket,
 * because the store-scope `threadItems` array carries both buckets and that
 * status is already what threadEntryToSessionItem keys on.
 */
export function archivedThreadItemsToSessionItems(entries: readonly ThreadListEntry[]): SessionItem[] {
  return entries
    .filter(hasSessionCustom)
    .filter((entry) => entry.status === 'archived')
    .map(threadEntryToSessionItem);
}

/** Every chat of a project the list knows: archived sessions, delegated tasks and side chats included. */
export function projectChatIds(entries: readonly ThreadListEntry[], projectId: string): string[] {
  return threadItemsToSessionItems(entries)
    .filter((item) => item.custom.projectId === projectId)
    .flatMap((item) => [item.remoteId, item.custom.sideChatId])
    .filter((id): id is string => id != null);
}
