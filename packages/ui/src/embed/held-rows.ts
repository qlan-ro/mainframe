import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { settled, useHeldQueue } from '@/features/chat/composer/queue/held-queue-store';
import { inTranscript, shownHeld } from '@/features/chat/composer/queue/held-batch';

type ChatState = Pick<ChatThreadState, 'chatId' | 'interactions' | 'messages'>;

const storedRows = (chatId: string) => useHeldQueue.getState().byChat[chatId]?.filter((row) => !row.back) ?? [];

/** What this window holds for the chat and can send again: not on its way, nor queued or sent after all. */
export function heldRows(state: ChatState) {
  const shown = inTranscript(state);
  const now = Date.now();
  return storedRows(state.chatId)
    .map((row) => settled(row, now))
    .filter((row) => !row.claim && !shown.has(row.messageId))
    .map(shownHeld);
}

/** A held row is this window's own: its edits and removal stay here. A queued one is the daemon's. */
export const isHeld = ({ chatId, interactions }: ChatState, messageId: string) =>
  !Object.values(interactions.queued).some((row) => row.messageId === messageId) &&
  storedRows(chatId).some((row) => row.messageId === messageId);
