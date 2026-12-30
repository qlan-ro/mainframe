import { beforeEach, expect, it, vi } from 'vitest';
import type { Attachment } from '@assistant-ui/react';

const removeAttachment = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/lib/api/attachments', () => ({ removeAttachment }));

import { forgetUpload } from '../forget-upload';
import { add, resetOutbox } from './outbox-kit';

const attachment = (name: string, data: string) =>
  ({
    ...{ id: name, type: 'document', name, status: { type: 'complete' } },
    content: [{ type: 'text', text: `data:text/plain;base64,${data}` }],
  }) as Attachment;

/** The box holds a message that was tried before, with its two files uploaded. */
const box = (rest = {}) =>
  add({
    ...{ chat: 'c1', state: 'placed', box: true, temporary: false },
    message: {
      text: 'Look at these',
      attachments: ['a.txt', 'b.txt'].map((name) => ({ name, mediaType: 'text/plain', data: 'aGk=' })),
      attachmentIds: ['id-a', 'id-b'],
    },
    ...rest,
  });

beforeEach(() => {
  resetOutbox();
  removeAttachment.mockClear();
});

it('has the daemon forget the uploaded copy of a file that leaves the message box', () => {
  box();
  forgetUpload(1, 'c1', attachment('b.txt', 'aGk='));
  expect(removeAttachment.mock.calls).toEqual([[1, 'c1', 'id-b']]);
});

it.each([
  ['was never uploaded', {}, 'c.txt'],
  ['belongs to a message that may have arrived', { maybe: true }, 'a.txt'],
])('asks for nothing when the file %s', (_, rest, name) => {
  box(rest);
  forgetUpload(1, 'c1', attachment(name, 'aGk='));
  expect(removeAttachment).not.toHaveBeenCalled();
});
