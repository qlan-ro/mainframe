import type { Chat } from '@qlan-ro/mainframe-types';
import { forkChat } from './api';
import type { ForkPoint } from './fork-point';
import { useChatsStore } from '../store/chats';
import { showToast } from '../store/toast';

/**
 * Whether the daemon can fork this chat. The adapter list advertises it
 * (`capabilities.fork`); a daemon without the route never sets it, which is
 * what hides the action there.
 */
export function canForkChat(adapters: readonly unknown[], chat: Chat | undefined): boolean {
  if (!chat) return false;
  if (chat.temporary || chat.noProject) return false;
  const adapter = adapters.find((a) => (a as { id?: string }).id === chat.adapterId) as
    { capabilities?: { fork?: boolean } } | undefined;
  return adapter?.capabilities?.fork === true;
}

/** Fork at `point` and hand back the new chat (already in the store); the daemon's refusal shows as a toast. */
export async function forkChatAt(chatId: string, point: ForkPoint): Promise<Chat | null> {
  try {
    const chat = await forkChat(chatId, point.kind === 'before' ? { fromMessageId: point.messageId } : undefined);
    useChatsStore.getState().addChat(chat);
    return chat;
  } catch (err) {
    console.warn('[fork] failed', err);
    showToast(`Could not fork: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}
