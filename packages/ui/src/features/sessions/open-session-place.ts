import type { SessionPlace } from '@qlan-ro/mainframe-client-core/api/session-link';
import { errorMessage } from '@/lib/error-message';
import { openSessionById } from '@/lib/session-nav';
import { mfToast } from '@/lib/toast';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useUiPrefs } from '@/store/ui-prefs';
import { jumpToActivitySource } from '../session-panel/activity-source';
import { takeTurn } from './navigation-turn';
import { chatControllerRegistry } from './runtime/chat-controller-registry';

const READY_MS = 15_000;

export function showChat(): void {
  useUiPrefs.getState().setSidebarView('chats');
  emitSurfaceIntent({ type: 'activate-surface', surface: 'chat' });
}

const isOnScreen = (chatId: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-mf-chat-thread]')].some((el) => el.dataset.mfChatId === chatId);

/** A session just switched to has no transcript to scroll until its messages are in. */
async function transcriptReady(chatId: string, isCurrent: () => boolean): Promise<boolean> {
  const deadline = Date.now() + READY_MS;
  while (isCurrent() && Date.now() < deadline) {
    if (isOnScreen(chatId) && chatControllerRegistry.get(chatId)?.shownMessages.length) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
}

/** Opens a session at one of its messages, at `words` in it. Whatever the person picks meanwhile wins. */
export async function openSessionPlace({ chatId, messageId, words }: SessionPlace & { words?: string }): Promise<void> {
  const isCurrent = takeTurn();
  try {
    const shown = await openSessionById(chatId, isCurrent);
    if (!isCurrent()) return;
    if (!shown) throw new Error('It may have been deleted, or it is on another worker.');
    showChat();
    if (!messageId || !(await transcriptReady(chatId, isCurrent))) return;
    if ((await jumpToActivitySource(chatId, { messageId, words })) === 'missing')
      mfToast.info('That message is no longer in this session');
  } catch (error) {
    if (isCurrent()) mfToast.error('Couldn’t open the session', { description: errorMessage(error) });
  }
}
