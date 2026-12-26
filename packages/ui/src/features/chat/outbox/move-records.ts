/** A chat that goes on on another worker takes its records along: what stands in its message box, and its rows. */
import type { LoadedAttachment } from '@/lib/api/attachments';
import { boundSummary } from '../composer/draft-content/bound-content';
import type { ParkedAt } from '../runtime/draft-stash';
import { rehome, useOutbox } from './outbox';
import type { OutboxRecord, OutboxState } from './record';

/** What is on its way, or in the daemon's queue, is settled where it was sent. */
const GOES: readonly OutboxState[] = ['failed', 'uncertain', 'returned', 'placed'];

type LoadFile = (chatId: string, id: string) => Promise<LoadedAttachment>;

/** Its uploads stay with the old worker, so the files go as they were, and Send now uploads them there. */
function moved({ draft, message, state }: OutboxRecord, files?: readonly LoadedAttachment[]): Partial<OutboxRecord> {
  const lacks = Boolean(message?.attachmentIds?.length) && !files && !message?.attachments?.length;
  // Notes and mentions point into the checkout the chat left: they go as the text that was sent.
  const bound = draft !== undefined && message !== undefined && boundSummary(draft) !== '';
  return {
    ...(message && {
      message: { ...message, attachmentIds: undefined, attachments: files ? [...files] : message.attachments },
    }),
    ...(bound && { draft: undefined }),
    ...(lacks &&
      state !== 'placed' && {
        state: state === 'returned' ? 'failed' : state,
        reason: 'Its files could not be taken along from the other worker.',
      }),
  };
}

export async function moveOutboxRecords(from: ParkedAt, to: ParkedAt, load: LoadFile): Promise<void> {
  const records = useOutbox
    .getState()
    .records.filter(
      ({ worker, chat, state }) => worker === from.workerId && chat === from.chatId && GOES.includes(state),
    );
  const needsFiles = ({ message }: OutboxRecord) => !message?.attachments?.length && !!message?.attachmentIds?.length;
  for (const record of records) if (!needsFiles(record)) rehome(record.id, GOES, to, moved);
  for (const { id, message } of records.filter(needsFiles)) {
    const files = await Promise.all((message?.attachmentIds ?? []).map((file) => load(from.chatId, file))).catch(
      (error: unknown) => {
        console.warn('[outbox] could not take the files of a message along', { id, error });
        return undefined;
      },
    );
    rehome(id, GOES, to, (record) => moved(record, files));
  }
}
