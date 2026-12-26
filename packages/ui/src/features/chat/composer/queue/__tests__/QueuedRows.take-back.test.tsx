/** A queued message on its way back to the field: never lost, never in two places, and never claimed before the daemon says so. */
import { expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { QueueTakeBack } from '@/lib/api/chats';
import { drop, REMOVABLE, recordsOf } from '../../../outbox/outbox';
import { hold, windowGone } from '../../../outbox/__tests__/outbox-kit';
import { useComposerSegments } from '../../segments/segment-store';
import {
  composer,
  fieldNow,
  getAttachment,
  mockChat,
  queue,
  queuedMessageStatus,
  ref,
  renderRows,
  rowIds,
  rows,
  takeQueued,
  toast,
} from './queued-rows-test-harness';

const records = () => recordsOf('chat-1').map(({ id, state }) => [id, state]);
const cancelled = (id: string, over: Parameters<typeof ref>[2] = {}): QueueTakeBack => ({
  outcome: 'cancelled',
  message: ref(id, 1, over),
});
/** The pencil on the only row; the daemon answers when `answer` is called. */
function press(id = 'm1') {
  let answer!: (reply: QueueTakeBack | Error) => void;
  takeQueued.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        answer = (reply) => (reply instanceof Error ? reject(reply) : resolve(reply));
      }),
  );
  fireEvent.click(screen.getAllByTestId('chat-queued-edit')[rowIds().indexOf(id)]!);
  return async (reply: QueueTakeBack | Error) => {
    await waitFor(() => expect(takeQueued).toHaveBeenCalledWith(id));
    await act(async () => answer(reply));
  };
}

it('puts an edited message below the draft with its files, only once the daemon has taken it out', async () => {
  composer.setText('my draft');
  mockChat.queued = queue(ref('m1', 1, { attachmentIds: ['a'] }));
  renderRows();
  const answer = press();
  await waitFor(() => expect(records()).toEqual([['m1', 'asking']]));
  expect(fieldNow()).toEqual({ text: 'my draft', files: [] });

  // Another device had reworded it: what the queue last held comes back.
  await answer(cancelled('m1', { content: 'reworded on the phone', attachmentIds: ['a'] }));
  await waitFor(() => expect(fieldNow()).toEqual({ text: 'my draft\n\nreworded on the phone', files: ['a.txt'] }));
  expect(records()).toEqual([['m1', 'placed']]);

  act(() => composer.clear());
  await waitFor(() => expect(records()).toEqual([]));
});

it('leaves the field alone when the message was delivered while it was being taken back', async () => {
  composer.setText('my draft');
  mockChat.queued = queue(ref('m1', 1));
  renderRows();
  await press()({ outcome: 'sent' });
  await waitFor(() => expect(toast.info).toHaveBeenCalledWith('This message was already sent', expect.anything()));
  expect(fieldNow().text).toBe('my draft');
  expect(records()).toEqual([]);
});

it.each([
  ['the connection drops', new Error('offline'), new Error('offline')],
  ['the daemon can’t tell', { outcome: 'unknown' } as const, { state: 'unknown' }],
])('says the message may have arrived when %s, and Edit then brings it back', async (_when, reply, status) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  if (status instanceof Error) queuedMessageStatus.mockRejectedValue(status);
  else queuedMessageStatus.mockResolvedValue(status);
  mockChat.queued = queue(ref('m1', 1));
  const { update } = renderRows();
  await press()(reply);
  mockChat.queued = {};
  update();
  await waitFor(() => expect(rows()[0]).toHaveTextContent('It may already have reached the agent.'));
  expect(fieldNow().text).toBe('');

  fireEvent.click(screen.getByTestId('chat-queued-edit'));
  await waitFor(() => expect(fieldNow().text).toBe('text m1'));
  expect(screen.queryByTestId('chat-queued-message')).toBeNull();
});

it('keeps the message queued when its files cannot be loaded', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  getAttachment.mockRejectedValueOnce(new Error('gone'));
  mockChat.queued = queue(ref('m1', 1, { attachmentIds: ['a'] }));
  renderRows();
  fireEvent.click(screen.getByTestId('chat-queued-edit'));
  await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
  expect(takeQueued).not.toHaveBeenCalled();
  expect(rowIds()).toEqual(['m1']);
});

it.each([
  ['missing from the queue and conversation comes back', 'not_found', [['m1', 'placed']]],
  ['already delivered stays out', 'delivered', []],
])('after a restart halfway, a message %s', async (_what, state, remaining) => {
  takeQueued.mockResolvedValue({ outcome: 'not_found' });
  queuedMessageStatus.mockResolvedValue({ state });
  hold('chat-1', ref('m1', 1), { state: 'asking' });
  await windowGone('m1');
  renderRows();
  await waitFor(() => expect(records()).toEqual(remaining));
  expect(fieldNow().text).toBe(state === 'not_found' ? 'text m1' : '');
});

it('brings the message back when the take-back fails but the daemon confirms nothing will send it', async () => {
  queuedMessageStatus.mockResolvedValue({ state: 'not_found' });
  mockChat.queued = queue(ref('m1', 1));
  renderRows();
  await press()(new Error('offline'));
  await waitFor(() => expect(fieldNow().text).toBe('text m1'));
});

it('retries a pencil request that was still queued at reload', async () => {
  takeQueued.mockResolvedValueOnce(cancelled('m1'));
  hold('chat-1', ref('m1', 1), { state: 'asking' });
  await windowGone('m1');
  renderRows();
  await waitFor(() => expect(fieldNow().text).toBe('text m1'));
});

it('brings back after a restart what was in the field and never sent', async () => {
  hold('chat-1', ref('m1', 1), { state: 'placed' });
  await windowGone('m1');
  renderRows();
  await waitFor(() => expect(fieldNow().text).toBe('text m1'));
});

it('returns everything a Stop took back in order, with files and one line, and asks for what the daemon parked', async () => {
  hold('chat-1', ref('m1', 1, { attachmentIds: ['a'] }), { stopped: true });
  hold('chat-1', ref('m3', 3), { stopped: true });
  hold('chat-1', ref('m2', 2), { state: 'asking', stopped: true });
  hold('chat-1', ref('m4', 4), { unconfirmed: true });
  mockChat.queued = queue(ref('m2', 2));
  takeQueued.mockResolvedValue(cancelled('m2', { content: 'parked' }));
  renderRows();

  await waitFor(() => expect(fieldNow()).toEqual({ text: 'text m1\n\nparked\n\ntext m3', files: ['a.txt'] }));
  expect(screen.getByTestId('composer-stopped')).toHaveTextContent('3 messages not sent: the session stopped.');
  expect(records()).toEqual([
    ['m1', 'placed'],
    ['m2', 'placed'],
    ['m3', 'placed'],
    ['m4', 'uncertain'],
  ]);

  act(() => composer.clear());
  await waitFor(() => expect(screen.queryByTestId('composer-stopped')).toBeNull());
});

it('gives back the quotes of a message nobody edited', async () => {
  const quote = { id: 'q', quote: 'the answer', text: 'why?' };
  const composition = { committed: [quote], liveQuote: null };
  const draft = { text: 'tail', composition, items: [], attachments: [], references: {} };
  hold('chat-1', ref('m1', 1), { draft });
  renderRows();
  await waitFor(() => expect(fieldNow().text).toBe('tail'));
  expect(useComposerSegments.getState().byThread['chat-1']?.committed).toEqual([quote]);
});

it('waits for the first queue removal before returning both stopped messages', async () => {
  mockChat.queued = queue(ref('m1', 1));
  hold('chat-1', ref('m1', 1), { stopped: true });
  hold('chat-1', ref('m2', 2), { stopped: true });
  const { update } = renderRows();
  await act(async () => {});
  expect(fieldNow().text).toBe('');
  mockChat.queued = {};
  update();
  await waitFor(() => expect(fieldNow().text).toBe('text m1\n\ntext m2'));
  expect(screen.getByTestId('composer-stopped')).toHaveTextContent('2 messages not sent');
});

it('reserves an edit until its files fail, then offers the original message again', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  let reject!: (error: Error) => void;
  getAttachment.mockReturnValueOnce(
    new Promise((_, fail) => {
      reject = fail;
    }),
  );
  hold('chat-1', ref('m1', 1, { attachmentIds: ['a'] }), { refused: 'offline' });
  renderRows();
  fireEvent.click(screen.getByTestId('chat-queued-edit'));
  expect(screen.queryByTestId('chat-queued-send-now')).toBeNull();
  expect(drop('m1', REMOVABLE)).toBe(false);
  await act(async () => reject(new Error('offline')));
  expect(await screen.findByTestId('chat-queued-send-now')).toBeVisible();
  expect(rows()[0]).toHaveTextContent('offline');
  expect(fieldNow().text).toBe('');
});
