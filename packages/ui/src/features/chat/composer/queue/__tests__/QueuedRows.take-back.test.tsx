/** A queued message on its way back to the field: never lost, never in two places, and never claimed before the daemon says so. */
import { expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { QueueTakeBack } from '@/lib/api/chats';
import { useHeldQueue } from '../held-queue-store';
import { keepDraft } from '../kept-drafts';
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

const store = () => useHeldQueue.getState();
const records = () => (store().byChat['chat-1'] ?? []).map(({ messageId, back }) => [messageId, back?.state]);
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
  expect(records()).toEqual([['m1', 'field']]);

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
  ['in neither the queue nor the conversation comes back', 'not_found', 'text m1'],
  ['already delivered does not', 'delivered', ''],
])('after a restart halfway, a message %s', async (_what, state, text) => {
  queuedMessageStatus.mockResolvedValue({ state });
  store().hold('chat-1', ref('m1', 1), { back: { state: 'asking' } });
  renderRows();
  await waitFor(() => expect(records()).toEqual(text ? [['m1', 'field']] : []));
  expect(fieldNow().text).toBe(text);
  expect(takeQueued).not.toHaveBeenCalled();
});

it('retries a pencil request that was still queued at reload', async () => {
  queuedMessageStatus.mockResolvedValue({ state: 'queued' });
  takeQueued.mockResolvedValueOnce(cancelled('m1'));
  store().hold('chat-1', ref('m1', 1), { back: { state: 'asking' } });
  renderRows();
  await waitFor(() => expect(fieldNow().text).toBe('text m1'));
});

it('brings back after a restart what was in the field and never sent', async () => {
  store().hold('chat-1', ref('m1', 1), { back: { state: 'field' } });
  renderRows();
  await waitFor(() => expect(fieldNow().text).toBe('text m1'));
});

it('returns everything a Stop took back in order, with files and one line, and asks for what the daemon parked', async () => {
  store().hold('chat-1', ref('m1', 1, { attachmentIds: ['a'] }));
  store().hold('chat-1', ref('m3', 3));
  store().hold('chat-1', ref('m2', 2), { back: { state: 'asking', stopped: true } });
  store().hold('chat-1', ref('m4', 4), { unconfirmed: true });
  mockChat.queued = queue(ref('m2', 2));
  takeQueued.mockResolvedValue(cancelled('m2', { content: 'parked' }));
  renderRows();

  await waitFor(() => expect(fieldNow()).toEqual({ text: 'text m1\n\nparked\n\ntext m3', files: ['a.txt'] }));
  expect(screen.getByTestId('composer-stopped')).toHaveTextContent('3 messages not sent: the session stopped.');
  expect(store().byChat['chat-1']!.find((row) => row.messageId === 'm4')?.back).toBeUndefined();

  act(() => composer.clear());
  await waitFor(() => expect(screen.queryByTestId('composer-stopped')).toBeNull());
});

it('gives back the quotes of a message nobody edited', async () => {
  const quote = { id: 'q', quote: 'the answer', text: 'why?' };
  const composition = { committed: [quote], liveQuote: null };
  keepDraft('m1', 'text m1', { text: 'tail', composition, items: [], attachments: [], references: {} });
  store().hold('chat-1', ref('m1', 1));
  renderRows();
  await waitFor(() => expect(fieldNow().text).toBe('tail'));
  expect(useComposerSegments.getState().byThread['chat-1']?.committed).toEqual([quote]);
});

it('waits for the first queue removal before returning both stopped messages', async () => {
  mockChat.queued = queue(ref('m1', 1));
  store().hold('chat-1', ref('m1', 1));
  store().hold('chat-1', ref('m2', 2));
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
  store().hold('chat-1', ref('m1', 1, { attachmentIds: ['a'] }), { refused: 'offline' });
  renderRows();
  fireEvent.click(screen.getByTestId('chat-queued-edit'));
  expect(screen.queryByTestId('chat-queued-send-now')).toBeNull();
  expect(store().claimOne('chat-1', 'm1', 'another-window')).toHaveLength(0);
  await act(async () => reject(new Error('offline')));
  expect(await screen.findByTestId('chat-queued-send-now')).toBeVisible();
  expect(rows()[0]).toHaveTextContent('offline');
  expect(fieldNow().text).toBe('');
});

it('ignores a late withdrawal when another window has the message in its field', async () => {
  store().hold('chat-1', ref('m1', 1), { back: { state: 'field', by: 'other' } });
  store().hold('chat-1', ref('m1', 1));
  expect(store().takeForField('chat-1', new Set(['other']), new Set())).toHaveLength(0);
  expect(store().takeForField('chat-1', new Set(), new Set())).toHaveLength(1);
});

it('returns what a closed window had in its field once, with its files, and leaves an open window its own', async () => {
  const locks = {
    query: async () => ({ held: [{ name: 'mf:window:open' }] }),
    request: async (_: string, run: () => unknown) => run(),
  };
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks }));
  const files = [{ name: 'note.txt', type: 'text/plain', data: 'YQ==', lastModified: 1 }];
  store().hold('chat-1', ref('m1', 1), { back: { state: 'field', by: 'closed', files } });
  store().hold('chat-1', ref('m2', 2), { back: { state: 'field', by: 'open' } });
  const { update } = renderRows();
  await waitFor(() => expect(fieldNow()).toEqual({ text: 'text m1', files: ['note.txt'] }));
  update();
  await act(async () => {});
  expect(fieldNow().text).toBe('text m1');
  expect(store().byChat['chat-1']!.find((row) => row.messageId === 'm2')?.back?.by).toBe('open');
  vi.unstubAllGlobals();
});
