/** Where a message is, over every message box, the outbox and the daemon. */
import { aui, region, text } from '@/features/sessions/runtime/__tests__/sessions-runtime-fixture';
import { screen } from '@testing-library/react';
import { draftItemsOf } from '@/features/chat/composer/draft-content/draft-content-store';
import { useOutbox } from '../outbox';
import type { OutboxRecord } from '../record';

export const WORDS = 'water the ferns';
/** The messages the daemon has. */
export const has: { chat: string; key: string; text: string; files: number }[] = [];
/** The chat that is open in its own tab. */
export const shown = { tab: '' };

const filesOf = ({ message, draft }: OutboxRecord) =>
  message?.attachmentIds?.length ?? message?.attachments?.length ?? draft?.attachments.length ?? 0;
const commentsIn = (thread: string) => draftItemsOf(thread).map(({ note }) => note);
const boxes = () =>
  ['side chat', 'tab'].flatMap((name) => {
    const within_ = screen.queryByRole('region', { name });
    const field = within_ && region(name).queryByTestId('chat-composer-input');
    if (!field) return [];
    const files = region(name).queryAllByTestId('composer-attachment-tile').length;
    const words = [(field as HTMLTextAreaElement).value, ...(name === 'tab' ? commentsIn(shown.tab) : [])].join('\n');
    return [{ where: `box:${name}`, text: words, files }];
  });

/** Every place that has the words, and how many files stand with them. One a box holds whole is there, not in its record. */
export function places() {
  const words = [text(), ...commentsIn(aui().threads.getState().mainThreadId)].join('\n');
  const main = { where: 'box:main', text: words, files: aui().composer.getState().attachments.length };
  const records = useOutbox
    .getState()
    .records.flatMap((record) =>
      record.state === 'placed'
        ? []
        : [{ where: record.state, text: record.message?.text ?? record.draft?.text ?? '', files: filesOf(record) }],
    );
  const daemon = has.map((one) => ({ where: 'daemon', text: one.text, files: one.files }));
  return [main, ...boxes(), ...records, ...daemon]
    .filter((place) => place.text.includes(WORDS))
    .map(({ where, files }) => ({ where, files }));
}
