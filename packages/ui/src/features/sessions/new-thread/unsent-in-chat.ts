/** What was written for a chat of the active worker and never sent, wherever it waits. A hand-off asks before the chat goes. */
import { boundSummary, NOTHING_BOUND } from '@/features/chat/composer/draft-content/bound-content';
import type { DraftCodeNote, DraftItem } from '@/features/chat/composer/draft-content/draft-content-store';
import { onWorkersForgotten } from '@/lib/unsent-shelf';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { dropDiffComments } from '@/features/chat/tools/bodies/kept-diff-comments';
import { belongs, scope, type Scope } from '@/features/chat/outbox/scope';
import { clearDraftConfig, endTemporary } from '../runtime/draft-config';
import { useNewThreadReady } from '../runtime/new-thread-ready-store';
import { temporaryAt } from './draft-privacy';
import { startDraftGeneration, endDraftGenerations } from './draft-generation';
import { filesAtRisk, keepBox, saveBox } from '@/features/chat/outbox/keep-box';
import { clearOpen } from '@/features/chat/outbox/open-composers';
import { OutboxSaveError, recordsOf, placedIn, purgeChat } from '@/features/chat/outbox/outbox';
import { isEmptyDraft, joinDrafts, takeStash, type DraftStash } from '@/features/chat/runtime/draft-stash';
import { readDraft, writtenThreads } from '@/features/chat/runtime/take-drafts';
import { usePendingNotesStore, type PendingNote } from '@/features/editor/inline-comments/pending-notes-store';
import { isDraftSessionId } from '@/store/layout-persist';
import { chatControllerRegistry } from '../runtime/chat-controller-registry';

type Listed = readonly { id: string; remoteId?: string; title?: string }[];
export const listedChat = (id: string) => readList().find((item) => item.id === id || item.remoteId === id);
let readList: () => Listed = () => [];
/** The open worker's session list. It knows the chat a draft became also after its controller was released. */
export function readChatsFrom(read: () => Listed): () => void {
  readList = read;
  return () => {
    readList = () => [];
  };
}

export function chatIdOf(threadId: string): string | undefined {
  if (!isDraftSessionId(threadId)) return threadId;
  const controller = chatControllerRegistry.get(threadId);
  if (controller?.hasRemoteId()) return controller.getDaemonId();
  return readList().find(({ id }) => id === threadId)?.remoteId;
}

export const writtenChats = () => [...new Set([...writtenThreads()].map((id) => chatIdOf(id) ?? id))];
/** A chat keeps the id of the draft it was until the next start. */
export const threadsOf = (chatId: string) => [
  ...new Set([chatId, ...[...writtenThreads()].filter((id) => (chatIdOf(id) ?? id) === chatId)]),
];

/** Everything written for the chat that its message box holds, or that waits for it. */
export function boxOf(chatId: string): DraftStash {
  return threadsOf(chatId)
    .map((id) => readDraft(id))
    .reduce(joinDrafts);
}

const itemOf = (note: PendingNote): DraftCodeNote => {
  const { id, filePath, startLine, endLine, lineContent, source, text } = note;
  const anchor = source === undefined ? undefined : { source, startLine, endLine };
  return { kind: 'code', id, filePath, startLine, endLine, lineContent, note: text, anchor };
};

/** The items of a message as last typed, and the comments that are not in it yet. */
function withTyped(items: readonly DraftItem[], notes: readonly PendingNote[]) {
  const typedFor = (id: string) => notes.find((note) => note.id === id);
  return {
    items: items.map((item) => ({ ...item, note: typedFor(item.id)?.text ?? item.note })),
    apart: notes.filter(({ id }) => !items.some((item) => item.id === id)).map(itemOf),
  };
}

export interface LeftBehind {
  /** "2 captures and 1 code note": what belongs to the checkout, also comments not added to the message yet. */
  stays: string;
  /** How many of its files only this app has until the chat arrives. */
  filesAtRisk?: 'all' | 'some';
}

/** What the message does not take along, or may lose, when the chat goes to another worker. */
export function leftBehind(chatId: string): LeftBehind {
  const box = boxOf(chatId);
  const stays = boundSummary(box.rest?.bound ?? NOTHING_BOUND, box.rest?.file ? 1 : 0);
  return { stays, filesAtRisk: filesAtRisk(chatId, box) };
}

/** Whether a message to this chat was written and is not in: in its box, waiting for one, or in the outbox. */
export function hasUnsentMessage(chatId: string): boolean {
  const box = boxOf(chatId);
  return !isEmptyDraft(box) || recordsOf(chatId).some(({ state }) => state !== 'accepted');
}

/** The box as last typed, and the comments that are not in it yet. */
export function latest(chatId: string) {
  return asTyped(boxOf(chatId));
}

export function asTyped(box: DraftStash) {
  const bound = box.rest?.bound ?? NOTHING_BOUND;
  const { items, apart } = withTyped(bound.items, bound.pending?.flatMap((group) => group.notes) ?? []);
  return { box: { ...box, rest: { ...box.rest, bound: { references: bound.references, items } } }, apart };
}
/** Puts it in the outbox, which brings it back should the app quit. Answers with the record `forgetTyped` is for. */
export function keepUnsent(chatId: string) {
  if (temporaryAt(chatId) !== false && hasUnsentMessage(chatId)) throw new Error('Cannot save a private draft.');
  const { box, apart } = latest(chatId);
  return keepBox(chatId, box, apart);
}
export function forStorage(draft: DraftStash): DraftStash {
  const { box, apart } = asTyped(draft);
  const { bound } = box.rest;
  return { ...box, rest: { ...box.rest, bound: { ...bound, items: [...apart, ...bound.items] } } };
}
/** Saves the box as it stands. A temporary chat's stays in memory. */
export function flushBox(chatId: string) {
  const box = forStorage(boxOf(chatId));
  if (placedIn(chatId).length) return void saveBox(chatId, box);
  if (isEmptyDraft(box) || temporaryAt(chatId) !== false) return;
  try {
    saveBox(chatId, box, true);
  } catch (error) {
    // The box still holds it, and the next change tries again.
    if (!(error instanceof OutboxSaveError)) throw error;
  }
}
export function emptyBox(chatId: string) {
  for (const thread of threadsOf(chatId)) {
    readDraft(thread, [], true);
    clearOpen(thread);
  }
}

function clearThread(thread: string) {
  startDraftGeneration(thread);
  usePendingNotesStore.getState().clearThread(thread);
  readDraft(thread, [], true);
  clearOpen(thread);
  clearDraftConfig(thread);
  endTemporary(thread);
  useNewThreadReady.getState().clearReady(thread);
}

export function forgetChat(place: Scope, aliases: string[] = []) {
  purgeChat(place.chat, place);
  dropDiffComments(place.chat, place.worker);
  takeStash(place.chat, place.worker);
  if (!belongs(place, scope(place.chat))) return;
  for (const id of new Set([...threadsOf(place.chat), ...aliases])) clearThread(id);
}

onWorkersForgotten((gone) => {
  if (!gone(getActiveDaemon().id)) return;
  for (const thread of writtenThreads()) clearThread(thread);
  endDraftGenerations();
});
