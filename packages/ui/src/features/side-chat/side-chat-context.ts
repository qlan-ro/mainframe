import { mfToast } from '@/lib/toast';
import { takeText } from '../chat/composer/unsent/open-composers';
import { useComposerSegments } from '../chat/composer/segments/segment-store';
import { chatControllerRegistry } from '../sessions/runtime/chat-controller-registry';
import { readMainChat } from './main-chat-text';
import { knownSideChats } from './side-chat-ids';

async function mainQuote(parentId: string) {
  const controller = chatControllerRegistry.get(parentId);
  if (!controller || controller.getState().chatConfig?.sideChatId) return null;
  try {
    const { text, cut, until } = await readMainChat(controller);
    if (!text) return null;
    const clock = until?.getTime() ? until.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : undefined;
    return {
      quote: `The main chat so far${cut ? ' (latest part)' : ''}\n\n${text}`,
      source: clock && `Up to ${clock}`,
    };
  } catch (error) {
    console.warn('[side-chat] could not read the main chat', error);
    mfToast.error('Couldn’t attach the main chat', { description: 'Its messages could not be read.' });
    return null;
  }
}

export async function prepareSideChat(parentId: string, selection?: string) {
  const known = knownSideChats(parentId);
  const main = await mainQuote(parentId);
  return (id: string) => {
    const { append, byThread } = useComposerSegments.getState();
    if (main && !known.has(id) && !byThread[id]) append(id, { ...main, liveText: '' });
    if (selection) append(id, { quote: selection, liveText: takeText(id), source: 'From the main chat' });
  };
}
