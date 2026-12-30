/** A message the person set aside to answer something first: one record, out of the box until they send or press its row. */
import { boxOf, emptyBox, forStorage } from '@/features/sessions/new-thread/unsent-in-chat';
import { temporaryAt } from '@/features/sessions/new-thread/draft-privacy';
import { mfToast } from '@/lib/toast';
import { dataOf } from '../composer/attachment-adapter';
import { settlePicks } from '../composer/draft-content/open-picks';
import { composerOnly, isEmptyDraft } from '../runtime/draft-stash';
import { recordOf } from './keep-box';
import { add, change, drop, placedIn, recordsOf, scope } from './outbox';
import type { OutboxRecord } from './record';

export const asideIn = (records: readonly OutboxRecord[]) =>
  records.find((r) => r.aside && r.state === 'placed' && !r.token);

/** `caret`: its place in the text, for when it comes back. */
export function setAside(chat: string, caret?: number): boolean {
  settlePicks();
  const box = composerOnly(forStorage(boxOf(chat)));
  const rows = placedIn(chat);
  if (isEmptyDraft(box) || asideIn(recordsOf(chat)) || rows.some((r) => r.token)) return false;
  if (box.incomplete || box.attachments.some((file) => dataOf(file) === undefined)) {
    mfToast.info('Wait until the file is read');
    return false;
  }
  const { message, ...written } = recordOf(rows, box);
  // Its files come back by the daemon's copies or from here, never from both.
  const uploaded = message.attachmentIds?.length === (message.attachments?.length ?? 0);
  const record = {
    ...written,
    message: { ...message, attachmentIds: uploaded ? message.attachmentIds : undefined },
    temporary: temporaryAt(chat),
    setup: undefined,
    box: undefined,
    stopped: undefined,
    aside: true,
    caretFromEnd: caret === undefined ? undefined : Math.max(0, box.text.length - caret),
  } as const;
  const [first, ...others] = rows;
  const id = first ? change(first.id, ['placed'], () => record)?.id : add(scope(chat), record);
  if (!id) return false;
  for (const other of others) drop(other.id, ['placed']);
  emptyBox(chat);
  return true;
}

/** Into the message box of its chat, below what stands there, as anything else that comes back. */
export function bringAside(chat: string): boolean {
  const aside = asideIn(recordsOf(chat));
  return !!change(aside?.id, ['placed'], () => ({ state: 'returned', aside: undefined }));
}
