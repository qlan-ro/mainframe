/** Messages that came back out of the queue, as a page without a message box shows them. */
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { recordsOf } from './outbox';
import type { OutboxRecord } from './record';

/** The phone's Send is bound to exactly these rows, in this order. */
export interface ShownHeld {
  messageId: string;
  content: string;
  attachmentIds?: string[];
  unconfirmed?: boolean;
}

export const shownHeld = ({ id, message, state }: OutboxRecord): ShownHeld => ({
  messageId: id,
  content: message?.text ?? '',
  attachmentIds: message?.attachmentIds && [...message.attachmentIds],
  ...(state === 'uncertain' && { unconfirmed: true }),
});

const HELD: readonly OutboxRecord['state'][] = ['failed', 'uncertain', 'returned', 'asking'];

/** Not those the daemon shows as queued or sent after all. */
export function heldRecords(state: Pick<ChatThreadState, 'chatId' | 'interactions' | 'messages'>): OutboxRecord[] {
  const shown = new Set([
    ...Object.values(state.interactions.queued).map(({ messageId }) => messageId),
    ...state.messages.map(({ id }) => id),
  ]);
  return recordsOf(state.chatId).filter(
    ({ queued, state: at, messageId }) => queued && HELD.includes(at) && !(messageId && shown.has(messageId)),
  );
}

const same = (a: ShownHeld, b: ShownHeld) =>
  a.messageId === b.messageId &&
  a.content === b.content &&
  (a.attachmentIds ?? []).join('\n') === (b.attachmentIds ?? []).join('\n') &&
  Boolean(a.unconfirmed) === Boolean(b.unconfirmed);

export const sameBatch = (a: readonly ShownHeld[], b: readonly ShownHeld[]) =>
  a.length === b.length && a.every((row, index) => same(row, b[index]!));
