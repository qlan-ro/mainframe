/** Records for tests, in the words of the daemon's queue. */
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { erase, readAll } from '../disk';
import { add, recordsOf, useOutbox } from '../outbox';
import type { OutboxRecord } from '../record';

type Held = Pick<QueuedMessageRef, 'messageId' | 'content' | 'timestamp'> & Partial<QueuedMessageRef>;

/** A message that came back out of the queue: refused, perhaps in, or due in the message box. */
export function hold(
  chat: string,
  { messageId, content, attachmentIds, timestamp }: Held,
  { refused, unconfirmed, ...rest }: { refused?: string; unconfirmed?: boolean } & Partial<OutboxRecord> = {},
): string {
  return add({
    ...{ id: messageId, messageId, chat, at: Date.parse(timestamp), queued: true, temporary: false },
    state: unconfirmed ? 'uncertain' : refused === undefined ? 'returned' : 'failed',
    reason: refused,
    message: { text: content, ...(attachmentIds && { attachmentIds }) },
    ...rest,
  });
}

/** What came back out of the queue and has not gone out again, in the words of its row. */
export const heldRows = (chat: string) =>
  recordsOf(chat)
    .filter(({ queued, state }) => queued && state !== 'sending')
    .map(({ id, message, at, state, key, reason }) => ({
      ...{ messageId: id, content: message?.text, state, key },
      ...(message?.attachmentIds && { attachmentIds: message.attachmentIds }),
      ...(reason && { refused: reason }),
      timestamp: new Date(at).toISOString(),
    }));

/** Everything this app wrote to disk, whatever the key. */
export const onDisk = (): string =>
  Array.from({ length: localStorage.length }, (_, index) => localStorage.getItem(localStorage.key(index)!)).join('\n');

export const heldTexts = (chat: string) => recordsOf(chat).map(({ message }) => message?.text);
export const heldIds = (chat: string) => recordsOf(chat).map(({ id }) => id);

export function resetOutbox(): void {
  useOutbox.setState({ records: [] });
  for (const { id } of readAll()) erase(id);
}
