import { errorMessage } from '@/lib/error-message';
import { openSideChat } from '@/lib/api/chats';
import { composeMessage, writtenText } from '@/features/chat/composer/draft-content/compose-message';
import type { DraftCodeNote, DraftQuote } from '@/features/chat/composer/draft-content/draft-content-store';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { mainQuote } from '@/features/side-chat/side-chat-context';
import { finishDiscarded } from '@/features/side-chat/discard-side-chat';
import { registerSideChat } from '@/features/side-chat/side-chat-ids';
import { claimFirstOpen } from '@/features/side-chat/side-chat-tab-store';
import { useLineQuestionsStore, type LineQuestion } from './line-questions-store';

export type Lines = Pick<DraftCodeNote, 'filePath' | 'startLine' | 'endLine' | 'lineContent'>;

const ONLY_ANSWER = 'Answer this question about the code. Don’t change any files.';

/** A new side chat knows nothing of the session, so its first question brings the session along. */
function questionText(question: string, lines: Lines, main: Omit<DraftQuote, 'id' | 'kind' | 'note'> | null): string {
  const quotes: DraftQuote[] = main ? [{ id: 'main', kind: 'quote', note: '', ...main }] : [];
  const code: DraftCodeNote = { id: 'lines', kind: 'code', note: question, ...lines };
  return composeMessage(writtenText(ONLY_ANSWER, quotes), [code]).body;
}

interface Ask {
  port: number;
  parentId: string;
  sessionId: string;
  noteId: string;
  question: string;
  lines: Lines;
  /** Asks this one again, in its place. */
  failed?: LineQuestion;
}

async function send(
  { port, parentId, sessionId, question, lines }: Ask,
  unsent: LineQuestion['prompt'],
  asked: (known: Partial<LineQuestion>) => void,
) {
  const prompt = unsent ?? {
    text: questionText(question, lines, await mainQuote(parentId)),
    key: crypto.randomUUID(),
  };
  await finishDiscarded(parentId);
  const { id: sideChatId } = await openSideChat(port, parentId);
  registerSideChat(sideChatId, parentId);
  // The answer shows under the line, so its tab doesn't come up by itself.
  claimFirstOpen(sessionId, sideChatId, parentId);
  asked({ sideChatId, prompt });
  const controller = chatControllerRegistry.getOrCreate(sideChatId, port);
  const { outcome } = await controller.sendKeyed(prompt.text, prompt.key, { readOnly: true });
  const result = await outcome;
  if (result.kind !== 'inserted') throw result.error;
  asked({ messageId: result.messageId });
}

/** Asks the session's side chat about some lines. What goes wrong shows with the question. */
export async function askSideChat(ask: Ask): Promise<void> {
  const { put } = useLineQuestionsStore.getState();
  const { failed } = ask;
  const unsent = failed?.messageId ? undefined : failed?.prompt;
  let question: LineQuestion = { id: failed?.id ?? crypto.randomUUID(), text: ask.question, prompt: unsent };
  const update = (known: Partial<LineQuestion>) => put(ask.noteId, (question = { ...question, ...known }));
  update({});
  try {
    await send(ask, unsent, update);
  } catch (error) {
    update({ error: errorMessage(error) });
  }
}
