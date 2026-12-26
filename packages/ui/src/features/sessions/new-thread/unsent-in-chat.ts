/** What was written for a chat of the active worker and never sent, wherever it waits. A hand-off asks before the chat goes. */
import { boundSummary, NOTHING_BOUND } from '@/features/chat/composer/draft-content/bound-content';
import type { DraftCodeNote, DraftItem } from '@/features/chat/composer/draft-content/draft-content-store';
import { restOf, takeRest } from '@/features/chat/composer/draft-content/draft-rest';
import { filesAtRisk, keepBox, saveBox } from '@/features/chat/outbox/keep-box';
import { writtenNow, clearOpen } from '@/features/chat/outbox/open-composers';
import { recordsOf, placedIn } from '@/features/chat/outbox/outbox';
import { isEmptyDraft, joinDrafts, peekStash, takeStash, type DraftStash } from '@/features/chat/runtime/draft-stash';
import { wholeDraft } from '@/features/chat/runtime/take-drafts';
import { typedNotesOf, type PendingNote } from '@/features/editor/inline-comments/pending-notes-store';
import { isDraftSessionId } from '@/store/layout-persist';
import { chatControllerRegistry } from '../runtime/chat-controller-registry';

export function chatIdOf(threadId: string): string | undefined {
  if (!isDraftSessionId(threadId)) return threadId;
  const controller = chatControllerRegistry.get(threadId);
  return controller?.hasRemoteId() ? controller.getDaemonId() : undefined;
}

const composersOf = (chatId: string) =>
  writtenNow().filter(({ threadId }) => (chatIdOf(threadId) ?? threadId) === chatId);
/** A chat keeps the id of the draft it was until the next start. */
const threadsOf = (chatId: string) => [...new Set([chatId, ...composersOf(chatId).map(({ threadId }) => threadId)])];

/** Everything written for the chat that its message box holds, or that waits for it. */
function boxOf(chatId: string): DraftStash {
  const composers = composersOf(chatId);
  return threadsOf(chatId)
    .map((id) => {
      const own = composers.filter(({ threadId }) => threadId === id);
      return wholeDraft(restOf(id), peekStash(id), own);
    })
    .reduce(joinDrafts);
}

const typedIn = (chatId: string): PendingNote[] => threadsOf(chatId).flatMap(typedNotesOf);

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
  const { items, references } = box.rest?.bound ?? NOTHING_BOUND;
  const { apart } = withTyped(items, typedIn(chatId));
  const stays = boundSummary({ items: [...items, ...apart], references }, box.rest?.file ? 1 : 0);
  return { stays, filesAtRisk: filesAtRisk(chatId, box) };
}

/** Whether a message to this chat was written and is not in: in its box, waiting for one, or in the outbox. */
export function hasUnsentMessage(chatId: string): boolean {
  const box = boxOf(chatId);
  return (
    !isEmptyDraft({ ...box, text: box.text.trim() }) ||
    typedIn(chatId).length > 0 ||
    recordsOf(chatId).some(({ state }) => state !== 'accepted')
  );
}

/** Puts it in the outbox, which brings it back should the app quit. Answers with the record `forgetTyped` is for. */
function latest(chatId: string) {
  const box = boxOf(chatId);
  const bound = box.rest?.bound ?? NOTHING_BOUND;
  const { items, apart } = withTyped(bound.items, typedIn(chatId));
  return { box: { ...box, rest: { ...box.rest, bound: { ...bound, items } } }, apart };
}
export function keepUnsent(chatId: string) {
  if (chatControllerRegistry.get(chatId)?.getState().chatConfig?.temporary) return;
  const { box, apart } = latest(chatId);
  return keepBox(chatId, box, apart);
}
export function flushBox(chatId: string) {
  if (placedIn(chatId).length) saveBox(chatId, latest(chatId).box);
}
export function emptyBox(chatId: string) {
  for (const thread of threadsOf(chatId)) {
    takeRest(thread);
    takeStash(thread);
    clearOpen(thread);
  }
}
