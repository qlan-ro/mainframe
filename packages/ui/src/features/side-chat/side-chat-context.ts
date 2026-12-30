import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { useDraftContent } from '../chat/composer/draft-content/draft-content-store';
import { chatControllerRegistry } from '../sessions/runtime/chat-controller-registry';
import { isDeleted } from '../undo-delete/pending';
import { mainChatHeading } from './main-chat-quote';
import { readMainChat } from './main-chat-text';
import { knownSideChats } from './side-chat-ids';

/** The main chat for a side chat that isn't there yet; null once it is. One being discarded no longer counts. */
export async function mainQuote(parentId: string) {
  const controller = chatControllerRegistry.get(parentId);
  const side = controller?.getState().chatConfig?.sideChatId;
  if (!controller || (side && !isDeleted({ kind: 'side-chat', worker: getActiveDaemon().id, key: side }))) return null;
  try {
    const { text, cut, until } = await readMainChat(controller);
    if (!text) return null;
    const clock = until?.getTime() ? until.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : undefined;
    return {
      quote: `${mainChatHeading(cut, clock)}\n\n${text}`,
      source: clock && `Up to ${clock}`,
    };
  } catch (error) {
    console.warn('[side-chat] could not read the main chat', error);
    mfToast.error('Couldn’t attach the main chat', { description: 'Its messages could not be read.' });
    return null;
  }
}

export async function prepareSideChat(parentId: string, selection?: string, source = 'From the main chat') {
  const known = knownSideChats(parentId);
  const main = await mainQuote(parentId);
  return (id: string) => {
    const { add, byThread } = useDraftContent.getState();
    if (main && !known.has(id) && !byThread[id]) add(id, [{ kind: 'quote', ...main, note: '' }], true);
    if (selection) add(id, [{ kind: 'quote', quote: selection, source, note: '' }]);
  };
}
