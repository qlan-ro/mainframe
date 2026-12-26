/** What was written for a chat of the active worker and never sent, wherever it waits. A hand-off asks before the chat goes. */
import { boundSummary, NOTHING_BOUND, type BoundContent } from '@/features/chat/composer/draft-content/bound-content';
import { draftItemsOf } from '@/features/chat/composer/draft-content/draft-content-store';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { useSessionReferences } from '@/features/chat/composer/sessions/session-reference-store';
import { writtenNow } from '@/features/chat/outbox/open-composers';
import { recordsOf } from '@/features/chat/outbox/outbox';
import { draftOfSent } from '@/features/chat/outbox/sent-text';
import { peekStash } from '@/features/chat/runtime/draft-stash';
import { typedNotesOf } from '@/features/editor/inline-comments/pending-notes-store';
import { isDraftSessionId } from '@/store/layout-persist';
import { chatControllerRegistry } from '../runtime/chat-controller-registry';

export function chatIdOf(threadId: string): string | undefined {
  if (!isDraftSessionId(threadId)) return threadId;
  const controller = chatControllerRegistry.get(threadId);
  return controller?.hasRemoteId() ? controller.getDaemonId() : undefined;
}

const boxesOf = (chatId: string) => writtenNow().filter(({ threadId }) => chatIdOf(threadId) === chatId);
/** A chat keeps the id of the draft it was until the next start. */
const threadsOf = (chatId: string) => new Set([chatId, ...boxesOf(chatId).map(({ threadId }) => threadId)]);

/** The notes, captures and mentions that belong to the chat's checkout, also comments not added to the message yet. */
function boundTo(chatId: string): BoundContent {
  const parts = [...threadsOf(chatId)].map((threadId): BoundContent => {
    const items = draftItemsOf(threadId);
    const typed = typedNotesOf(threadId).filter(({ id }) => !items.some((item) => item.id === id));
    return {
      items: [...items, ...typed.map(({ text: note, ...rest }) => ({ ...rest, kind: 'code' as const, note }))],
      references: useSessionReferences.getState().byThread[threadId] ?? {},
    };
  });
  return [...parts, peekStash(chatId)?.rest?.bound ?? NOTHING_BOUND].reduce((all, { items, references }) => ({
    items: [...all.items, ...items],
    references: { ...all.references, ...references },
  }));
}

/** "2 captures and 1 code note": what stays in the checkout while the words of the message go along. */
export const boundToCheckout = (chatId: string): string => boundSummary(boundTo(chatId));

/** Whether a message to this chat was written and is not in: in its box, waiting for one, or in the outbox. */
export function hasUnsentMessage(chatId: string): boolean {
  if (peekStash(chatId) || boundToCheckout(chatId) !== '') return true;
  if (recordsOf(chatId).some(({ state }) => state !== 'accepted')) return true;
  const segments = useComposerSegments.getState().byThread;
  return boxesOf(chatId).some(({ threadId, text, attachments }) => {
    const { liveQuote, committed = [] } = segments[threadId] ?? {};
    return /\S/.test(text) || attachments.length + committed.length > 0 || !!liveQuote;
  });
}

/** The words the box got from the outbox, which brings them back after a restart by itself. */
const wordsFromOutbox = (chatId: string): string[] =>
  recordsOf(chatId)
    .filter(({ state, unsaved }) => state === 'placed' && !unsaved)
    .flatMap(({ draft, message, setup }) => [
      draft?.text ?? draftOfSent(message?.text ?? '', []).text,
      setup?.task?.prompt ?? '',
    ]);

/** The words that only the message box has, for a record that has to outlive the app. */
export function unsentText(chatId: string): string {
  const written = [peekStash(chatId)?.text ?? '', ...boxesOf(chatId).map(({ text }) => text)]
    .filter((text) => /\S/.test(text))
    .join('\n\n');
  return wordsFromOutbox(chatId)
    .reduce((text, words) => text.replace(words, () => ''), written)
    .trim();
}
