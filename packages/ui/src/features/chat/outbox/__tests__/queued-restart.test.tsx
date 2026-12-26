/** A message that waits in the daemon's queue while the app is closed and started again. */
import {
  aui,
  flush,
  notices,
  reconnect,
  region,
  send,
  text,
  type,
} from '@/features/sessions/runtime/__tests__/sessions-runtime-fixture';
import { deferred } from '../../controller/__tests__/acp-plane-kit';
import { act, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { draftItemsOf } from '@/features/chat/composer/draft-content/draft-content-store';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { getAttachment } from '@/lib/api/attachments';
import { queuedMessageStatus, takeBackQueuedMessage } from '@/lib/api/chats';
import { useOutbox } from '../outbox';
import {
  acp,
  comment,
  COMMENT,
  openChat,
  queue,
  restartWithQueue,
  startDaemon,
  stopDaemon,
  WORDS,
} from './every-send-kit';
import { onDisk } from './outbox-kit';

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  startDaemon();
});
afterEach(() => {
  stopDaemon();
  vi.restoreAllMocks();
});

/** The pencil on the row of the daemon's queue. */
const takeBack = async () => {
  await act(async () => fireEvent.click(region('main').getByTestId('chat-queued-edit')));
  await flush();
};

it('keeps the queued message and comments when Stop answers during Edit', async () => {
  const chat = await openChat(true);
  await comment();
  await type('ship it');
  await send();
  const call = acp.promptCalls[1]!;
  const row = await queue(call);
  await act(async () => acp.emitQueueState(chat, [row]));
  const reply = deferred<{ outcome: 'not_found' }>();
  vi.mocked(takeBackQueuedMessage).mockReturnValueOnce(reply.promise);
  vi.mocked(queuedMessageStatus).mockResolvedValue({ state: 'not_found' });
  await takeBack();
  await waitFor(() => expect(takeBackQueuedMessage).toHaveBeenCalled());
  await act(async () => {
    call.refuse({ code: -32800, data: { '_mainframe.dev': { withdrawn: 'session_cancel', draft: row } } });
    acp.emitQueueState(chat, []);
    reply.resolve({ outcome: 'not_found' });
  });
  await waitFor(() => expect(text()).toBe('ship it'));
  expect(draftItemsOf(aui().threads.getState().mainThreadId)).toMatchObject([COMMENT]);
  expect(onDisk()).toContain('ship it');
});

it('restores a photo when Stop answers while the pencil is loading the file', async () => {
  const chat = await openChat(true);
  await type('ship it');
  await send();
  const call = acp.promptCalls[1]!;
  const row = { ...(await queue(call)), attachmentIds: ['photo'] };
  await act(async () => acp.emitQueueState(chat, [row]));
  const file = deferred<Awaited<ReturnType<typeof getAttachment>>>();
  vi.mocked(getAttachment).mockReturnValueOnce(file.promise);
  vi.mocked(takeBackQueuedMessage).mockResolvedValueOnce({ outcome: 'not_found' });
  vi.mocked(queuedMessageStatus).mockResolvedValue({ state: 'not_found' });
  await takeBack();
  await waitFor(() => expect(getAttachment).toHaveBeenCalled());
  await act(async () => {
    call.refuse({ code: -32800, data: { '_mainframe.dev': { withdrawn: 'session_cancel', draft: row } } });
    acp.emitQueueState(chat, []);
  });
  await act(async () =>
    file.resolve({ name: 'one.png', mediaType: 'image/png', data: 'YQ==', kind: 'image', sizeBytes: 1 }),
  );
  await waitFor(() => expect(text()).toBe('ship it'));
  expect(
    aui()
      .composer.getState()
      .attachments.map((f) => f.name),
  ).toEqual(['one.png']);
});

it('gives a queued message back with its comments on their lines after a restart', async () => {
  const chat = await openChat(true);
  await comment();
  await type('ship it');
  await send();
  const call = acp.promptCalls[1]!;
  const content = call.text;
  const ref = await queue(call);
  await restartWithQueue(chat, ref);
  // The daemon's row shows it, and nothing says that it may be lost.
  expect(notices()).toEqual([]);
  expect(region('main').getAllByTestId('chat-queued-message')).toHaveLength(1);

  vi.mocked(takeBackQueuedMessage).mockResolvedValue({ outcome: 'cancelled', message: { ...ref, content } } as never);
  await takeBack();
  expect(text()).toBe('ship it');
  expect(draftItemsOf(aui().threads.getState().mainThreadId)).toMatchObject([COMMENT]);
  expect(useOutbox.getState().records).toMatchObject([{ state: 'placed' }]);
});

it('gives back what another device made of a queued message, not what this one wrote', async () => {
  const chat = await openChat(true);
  await comment();
  await send();
  const ref = await queue(acp.promptCalls[1]!);
  await restartWithQueue(chat, ref);
  const message = { ...ref, content: 'only this now' };
  vi.mocked(takeBackQueuedMessage).mockResolvedValue({ outcome: 'cancelled', message } as never);
  await takeBack();
  expect(text()).toBe('only this now');
  expect(draftItemsOf(aui().threads.getState().mainThreadId)).toEqual([]);
});

it.each(['delivered', 'not_found'] as const)('reconciles a queued message after restart on %s', async (state) => {
  const chat = await openChat(true);
  await comment();
  await send();
  const ref = await queue(acp.promptCalls[1]!);
  await restartWithQueue(chat, ref);
  expect(useOutbox.getState().records).toHaveLength(1);
  vi.mocked(queuedMessageStatus).mockResolvedValue({ state });
  await reconnect();
  if (state === 'delivered') {
    expect(useOutbox.getState().records).toEqual([]);
    expect(onDisk()).not.toContain(WORDS);
  } else {
    expect(useOutbox.getState().records).toMatchObject([{ state: 'uncertain', draft: { items: [COMMENT] } }]);
    expect(onDisk()).toContain(WORDS);
  }
});

it('puts a message a Stop parks after the restart back in the box, with its comments', async () => {
  const chat = await openChat(true);
  await comment();
  await type('ship it');
  await send();
  const ref = await queue(acp.promptCalls[1]!);
  await restartWithQueue(chat, ref);
  vi.mocked(takeBackQueuedMessage).mockResolvedValue({ outcome: 'cancelled', message: ref } as never);
  // As the Stop button does.
  const controller = chatControllerRegistry.get(chat)!;
  await act(async () => controller.cancel().then(() => controller.holdParked()));
  await act(async () => acp.emitQueueState(chat, []));
  await waitFor(() => expect(text()).toBe('ship it'));
  expect(draftItemsOf(aui().threads.getState().mainThreadId)).toMatchObject([COMMENT]);
});

it('keeps structured comments when a take-back still finds the message queued', async () => {
  const chat = await openChat(true);
  await comment();
  await send();
  const ref = await queue(acp.promptCalls[1]!);
  await restartWithQueue(chat, ref);
  vi.mocked(takeBackQueuedMessage).mockResolvedValue({ outcome: 'unknown' });
  await takeBack();
  expect(useOutbox.getState().records).toMatchObject([{ draft: { items: [COMMENT] } }]);
  expect(text()).toBe('');
});

it.each([false, true])('handles the original prompt arriving after Edit (changed %s)', async (changed) => {
  const chat = await openChat(true);
  await type('ship it');
  await send();
  const call = acp.promptCalls[1]!;
  const row = await queue(call);
  await act(async () => acp.emitQueueState(chat, [row]));
  vi.mocked(takeBackQueuedMessage).mockResolvedValueOnce({ outcome: 'unknown' });
  vi.mocked(queuedMessageStatus).mockResolvedValue({ state: 'unknown' });
  await takeBack();
  await act(async () => acp.emitQueueState(chat, []));
  await waitFor(() => expect(useOutbox.getState().records[0]?.state).toBe('uncertain'));
  await takeBack();
  await waitFor(() => expect(text()).toBe('ship it'));
  if (changed) await type('try later');
  await act(async () => call.insert(row.messageId));
  await waitFor(() => expect(text()).toBe(changed ? 'try later' : ''));
  expect(useOutbox.getState().records).toHaveLength(Number(changed));
});
