import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { HeldMessage } from './held-queue-store';

/** A held row as the phone shows it: its Send is bound to exactly these rows, in this order. */
export interface ShownHeld {
  messageId: string;
  content: string;
  attachmentIds?: string[];
  unconfirmed?: boolean;
}

/** The held rows go out together, so the button on the first says how many. */
export function sendHeldLabel(rows: readonly HeldMessage[]): string {
  const again = rows.some((row) => row.unconfirmed) ? ' again (may duplicate)' : '';
  if (rows.length === 1) return again ? `Send${again}` : 'Send now';
  return `Send ${rows.length === 2 ? 'both' : `all ${rows.length}`}${again}`;
}

export const shownHeld = ({ messageId, content, attachmentIds, unconfirmed }: HeldMessage): ShownHeld => ({
  messageId,
  content,
  attachmentIds,
  ...(unconfirmed && { unconfirmed }),
});

/** Held rows the transcript already shows as queued or sent: the daemon has them, so they are not shown as held. */
export const inTranscript = (
  state: Pick<ChatThreadState, 'interactions' | 'messages'>,
): ReadonlySet<string | undefined> =>
  new Set([
    ...Object.values(state.interactions.queued).map((row) => row.messageId),
    ...state.messages.map((message) => message.id),
  ]);

const same = (a: ShownHeld, b: ShownHeld) =>
  a.messageId === b.messageId &&
  a.content === b.content &&
  (a.attachmentIds ?? []).join('\n') === (b.attachmentIds ?? []).join('\n') &&
  Boolean(a.unconfirmed) === Boolean(b.unconfirmed);

export const sameBatch = (a: readonly ShownHeld[], b: readonly ShownHeld[]) =>
  a.length === b.length && a.every((row, index) => same(row, b[index]!));
