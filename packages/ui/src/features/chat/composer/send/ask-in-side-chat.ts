/** ⇧⌘Enter: what the message box holds goes to the chat's side chat, while its agent works on. */
import type { AppendMessage } from '@assistant-ui/react';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import { watchPlace } from '@/features/sessions/new-thread/draft-place';
import { temporaryAt } from '@/features/sessions/new-thread/draft-privacy';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { openFreshSideChat } from '@/features/side-chat/discard-side-chat';
import { findMainChat } from '@/features/side-chat/main-chat-quote';
import { mainQuote } from '@/features/side-chat/side-chat-context';
import { registerSideChat } from '@/features/side-chat/side-chat-ids';
import { claimFirstOpen } from '@/features/side-chat/side-chat-tab-store';
import { openAutomaticSideChatTab } from '@/features/side-chat/use-side-chat-tab';
import { bringAside } from '../../outbox/aside';
import { canLeaveBox } from '../../outbox/keep-box';
import { add, outboxMetadata, scope } from '../../outbox/outbox';
import { toUploadItems } from '../attachment-adapter';
import { draftItemsOf, useDraftContent, type DraftItem } from '../draft-content/draft-content-store';
import { emptyComposer, readOutgoing, userMessage, type Composer, type Outgoing } from './outgoing-draft';

interface Ask {
  threadId: string;
  /** The daemon's id of the chat. */
  chatId: string;
  /** The session whose workspace shows the side chat. */
  sessionId: string | null;
  port: number;
  composer: Composer;
  /** Everything in the box, to tell whether it changed meanwhile. */
  content: () => string;
}

/** A side chat opened but never written in still holds the main chat in its own box. */
const unsentMainChat = (sideChatId: string) =>
  draftItemsOf(sideChatId).filter((item) => item.kind === 'quote' && findMainChat(item.quote));

function record({ port, chatId }: Ask, sideChatId: string, { body, attachments, submitted, chosen }: Outgoing) {
  const uploads = toUploadItems(attachments);
  if (uploads.length !== attachments.length) throw new Error('One of its files could not be read.');
  const message = {
    text: body.trim(),
    ...(uploads.length && { attachments: uploads }),
    ...(chosen && { sendMeta: { turnContext: { fileReference: chosen.reference } } }),
  };
  if (!canLeaveBox(chatId, message)) throw new Error('A file of this message is missing. Add it again or remove it.');
  return add(scope(sideChatId, port), {
    message,
    temporary: temporaryAt(chatId),
    draft: submitted,
  });
}

async function ask(input: Ask): Promise<void> {
  const { threadId, chatId, sessionId, port, composer, content } = input;
  const here = watchPlace(threadId);
  const before = content();
  const main = await mainQuote(chatId);
  const { id: sideChatId } = await openFreshSideChat(port, chatId);
  registerSideChat(sideChatId, chatId);
  if (sessionId) {
    claimFirstOpen(sessionId, sideChatId, chatId);
    openAutomaticSideChatTab(sideChatId, sessionId);
  }
  if (!here() || content() !== before) throw new Error('The message changed. It is still in the message box.');
  const waiting = unsentMainChat(sideChatId);
  const known: DraftItem[] = main ? [{ id: crypto.randomUUID(), kind: 'quote', note: '', ...main }] : waiting;
  const outgoing = readOutgoing(threadId, composer, known);
  if (!outgoing) throw new Error('It is still in the message box.');
  const id = record(input, sideChatId, outgoing);
  for (const item of waiting) useDraftContent.getState().remove(sideChatId, item.id);
  emptyComposer(threadId, composer, outgoing, chatId);
  bringAside(chatId);
  const message: AppendMessage = {
    ...userMessage(outgoing, outboxMetadata(id)),
    createdAt: new Date(),
    parentId: null,
    sourceId: null,
  };
  // A send that fails is kept as a row over the side chat's own message box.
  void chatControllerRegistry
    .getOrCreate(sideChatId, port)
    .sendMessage(message)
    .catch((error: unknown) => console.warn('[side-chat] send failed', error));
}

const asking = new Set<string>();

export async function askInSideChat(input: Ask): Promise<void> {
  if (asking.has(input.threadId)) return;
  asking.add(input.threadId);
  try {
    await ask(input);
  } catch (error) {
    mfToast.error('Couldn’t ask the side chat', { description: errorMessage(error) });
  } finally {
    asking.delete(input.threadId);
  }
}
