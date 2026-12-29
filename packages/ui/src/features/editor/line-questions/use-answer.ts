import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { messageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { normalizeMessage } from '@/features/chat/view-model/aui-bridge';
import {
  hasPendingGate,
  isRunningFromState,
  useOptionalControllerState,
  useSideChatController,
} from '@/features/side-chat/use-side-chat-controller';
import { useKeepAttached } from '@/features/workspace-chat/use-conversation-thread';
import type { LineQuestion } from './line-questions-store';

export interface Answer {
  text: string;
  state: 'waiting' | 'needs-you' | 'done' | 'failed';
  reason?: string;
}

/** What was written after the last tool call that followed the question, up to the next one. */
function replyTo(messageId: string, { messages }: ChatThreadState): { text: string; last: boolean } | null {
  const at = messages.findIndex(({ id }) => id === messageId);
  if (at < 0) return null;
  let text: string[] = [];
  for (const like of messages.slice(at + 1)) {
    const message = normalizeMessage(like);
    if (message.role === 'user' && !messageMeta(message)?.hiddenPromptEvent)
      return { text: text.join('\n\n'), last: false };
    if (message.role !== 'assistant') continue;
    for (const part of message.content) {
      if (part.type === 'tool-call') text = [];
      else if (part.type === 'text') text.push(part.text);
    }
  }
  return { text: text.join('\n\n'), last: true };
}

export function answerOf({ messageId, error }: LineQuestion, chat: ChatThreadState | null): Answer {
  if (error) return { text: '', state: 'failed', reason: error };
  const reply = messageId && chat ? replyTo(messageId, chat) : null;
  if (!reply || reply.last) {
    const text = reply?.text ?? '';
    if (chat && hasPendingGate(chat)) return { text, state: 'needs-you' };
    if (!reply || (chat && isRunningFromState(chat))) return { text, state: 'waiting' };
  }
  if (!reply.text) return { text: '', state: 'failed', reason: 'The side chat stopped before it answered.' };
  return { text: reply.text, state: 'done' };
}

/** The answers to the questions on a comment, as they are written. All of them come from one side chat. */
export function useAnswers(questions: readonly LineQuestion[]): Answer[] {
  const controller = useSideChatController(questions.flatMap(({ sideChatId }) => sideChatId ?? []).pop());
  useKeepAttached(controller);
  const chat = useOptionalControllerState(controller);
  return questions.map((question) => answerOf(question, chat));
}
