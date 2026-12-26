/**
 * draft-stash — a message that is not sent yet, while no composer holds it:
 * between an offload release and the next mount (#178), on its way between the
 * chat column and a workspace tab, or while another worker is active.
 *
 * Marking is explicit and consumed by the first capture: `OffloadRelease`
 * marks only the threads it is about to detach, so an unrelated unmount
 * (delete, archive — a subtree that never remounts) never stashes a draft
 * nobody will read. `use-composer-draft.ts` calls `captureIfMarked` from its
 * unmount cleanup and `takeStash` from its mount effect for the same thread id.
 */
import type { DraftCfg } from '@/features/sessions/runtime/draft-config';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { createShelf } from '@/lib/unsent-shelf';
import { isEmptyRest, joinProse, proseOnly, type DraftRest } from '../composer/draft-content/draft-rest';

export interface DraftStash {
  readonly boxId?: string;
  readonly parked?: { temporary?: boolean; title?: string; workerLabel: string };
  readonly setup?: DraftCfg;
  readonly incomplete?: boolean;
  readonly text: string;
  readonly attachments: readonly File[];
  /** Only while another worker is active: the composer's own stores are emptied then. */
  readonly rest?: DraftRest;
}

const pending = new Set<string>();
const stash = createShelf<DraftStash>();
export const parkedDrafts = stash.entries;
const waiters = new Map<string, Set<() => void>>();
const workerId = () => getActiveDaemon().id;

export function isEmptyDraft({ text, attachments, rest, setup, incomplete }: DraftStash): boolean {
  return (
    !incomplete && !setup?.task && !setup?.taskKey && !text.trim() && attachments.length === 0 && isEmptyRest(rest)
  );
}

export function composerOnly(draft: DraftStash): DraftStash {
  const { rest } = draft;
  return rest ? { ...draft, rest: { ...rest, bound: { ...rest.bound, pending: undefined } } } : draft;
}

export function joinDrafts(first: DraftStash, second: DraftStash): DraftStash {
  return {
    ...joinProse(first, second),
    boxId: first.boxId ?? second.boxId,
    parked: second.parked ?? first.parked,
    setup: first.setup ?? second.setup,
    incomplete: first.incomplete || second.incomplete,
    attachments: [...first.attachments, ...second.attachments],
  };
}

function keep(chatId: string, draft: DraftStash): void {
  stash.keep(workerId(), chatId, draft);
  const set = waiters.get(chatId);
  if (set == null) return;
  waiters.delete(chatId);
  for (const callback of set) callback();
}

/** Call BEFORE detaching a thread whose composer draft should survive the unmount. */
export function markForStash(chatId: string): void {
  pending.add(chatId);
}

/**
 * Call from the runtime hook's unmount cleanup. No-op unless `markForStash`
 * was called for this id.
 *
 * Guards against a lost-draft race (the chat-switch regression this fixed):
 * `handoffDraft` can land a non-empty stash for this SAME id (this instance
 * handed off whatever the user typed before it lost displayed status)
 * BEFORE `OffloadRelease` later marks and evicts this now-empty instance. An
 * empty capture must never clobber that — it would overwrite the user's real
 * draft with the cleared composer nobody is looking at.
 */
export function captureIfMarked(chatId: string, draft: DraftStash): void {
  if (!pending.delete(chatId)) return;
  const existing = stash.peek(workerId(), chatId);
  if (isEmptyDraft(draft) && existing != null && !isEmptyDraft(existing)) return;
  keep(chatId, draft);
}

/** Call from the runtime hook's mount effect. One-shot: consumes the stash. */
export function takeStash(chatId: string, worker = workerId()): DraftStash | undefined {
  return stash.take(worker, chatId);
}

/** The stashed message's text alone, for the quote it answered. Its files wait on for the composer. */
export function takeStashedText(chatId: string): string {
  const stashed = stash.take(workerId(), chatId);
  if (!stashed) return '';
  const rest = { ...stashed, text: '' };
  if (!isEmptyDraft(rest)) stash.keep(workerId(), chatId, rest);
  return stashed.text;
}

/** The active worker's chats with a stashed message. */
export function stashedChats(): string[] {
  return stash.ids(workerId());
}

/** Without taking it. Undefined when nothing was written in it. */
export function peekStash(chatId: string): DraftStash | undefined {
  const stashed = stash.peek(workerId(), chatId);
  return stashed && !isEmptyDraft(stashed) ? stashed : undefined;
}

export const hasStash = (chatId: string): boolean => peekStash(chatId) !== undefined;

/**
 * Pass a draft from the composer that stops showing a chat to the one that
 * starts: the chat column's to a workspace tab's when the chat opens there, and
 * a tab's own on its way out (`DraftKeeper`). Unconditional: the caller holds the
 * latest state.
 */
export function handoffDraft(chatId: string, draft: DraftStash): void {
  keep(chatId, draft);
}

function park(worker: string, chatId: string, draft: DraftStash): void {
  const earlier = stash.take(worker, chatId);
  const merged = earlier ? joinDrafts(earlier, draft) : draft;
  stash.keep(worker, chatId, { ...merged, boxId: merged.boxId ?? crypto.randomUUID() });
}

/** Keeps a draft for the next time its chat is opened on this worker. Silent: the composers still mounted are on their way out. */
export function parkDraft(chatId: string, draft: DraftStash): void {
  park(workerId(), chatId, draft);
}

export interface ParkedAt {
  workerId: string;
  chatId: string;
}

/** Gives the chat that stands for another one now what waits for it. What was bound to the old checkout is dropped. */
export function moveParkedDraft(from: ParkedAt, to: ParkedAt): void {
  const parked = stash.take(from.workerId, from.chatId);
  if (!parked) return;
  const draft = { ...parked, parked: undefined, setup: undefined, rest: proseOnly(parked.rest?.composition) };
  if (!isEmptyDraft(draft)) park(to.workerId, to.chatId, draft);
}

/**
 * Wait for a draft to arrive for `chatId` when `takeStash` found nothing YET.
 * Whether the composer giving it up has run its handoff by the time the one
 * taking over mounts is NOT guaranteed (two commits, either order). Call
 * `takeStash` first; only register a waiter if it returns nothing. Returns an
 * unsubscribe function — call it on cleanup so an unmounted consumer that never
 * got a draft doesn't leak a listener.
 */
export function waitForStash(chatId: string, onReady: () => void): () => void {
  let set = waiters.get(chatId);
  if (set == null) {
    set = new Set();
    waiters.set(chatId, set);
  }
  set.add(onReady);
  return () => {
    const current = waiters.get(chatId);
    if (current == null) return;
    current.delete(onReady);
    if (current.size === 0) waiters.delete(chatId);
  };
}
