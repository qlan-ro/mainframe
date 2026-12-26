import { buildTurns } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/build-turns';
import { messageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { chatControllerRegistry } from '../sessions/runtime/chat-controller-registry';
import { useComposerSegments } from '../chat/composer/segments/segment-store';
import { loadConversation } from '../chat/messages/transcript-markdown';
import { chatTurnScope } from '../chat/messages/turn/chat-turns';
import { normalizeMessage } from '../chat/view-model/aui-bridge';
import { knownSideChats } from './side-chat-ids';
import { mfToast } from '@/lib/toast';

function finishedConversation(state: ChatThreadState) {
  const messages = state.messages.map(normalizeMessage);
  const { slices, turns } = buildTurns(messages, chatTurnScope(state));
  const lines: string[] = [];
  let end = 0;
  for (const message of messages) {
    const meta = messageMeta(message);
    if (message.role === 'user' && !meta?.hiddenPromptEvent && !meta?.pending && !meta?.queued) {
      const text = meta?.cleanText ?? message.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n');
      if (text) lines.push('You: ' + text);
    }
    const slice = slices.get(message.id);
    if (!slice || turns.get(slice.turnKey)?.running || meta?.errorText) continue;
    const reply = slice.answer.flatMap(({ part }) => (part.type === 'text' ? [part.text] : [])).join('\n');
    if (!reply) continue;
    lines.push('Assistant: ' + reply);
    end = lines.length;
  }
  return lines.slice(0, end).join('\n\n');
}

async function mainQuote(parentId: string) {
  const controller = chatControllerRegistry.get(parentId);
  if (!controller || controller.getState().chatConfig?.sideChatId) return '';
  try {
    return finishedConversation(await loadConversation(controller));
  } catch {
    mfToast.error('Could not attach the main chat. Its history is unavailable.');
    return '';
  }
}

export async function prepareSideChat(parentId: string, selection?: string) {
  const known = knownSideChats(parentId);
  const context = await mainQuote(parentId);
  return (id: string) => {
    const { append } = useComposerSegments.getState();
    if (context && !known.has(id) && !useComposerSegments.getState().byThread[id])
      append(id, { quote: context, liveText: '', source: 'The main chat so far' });
    if (selection) append(id, { quote: selection, liveText: '', source: 'From the main chat' });
  };
}
