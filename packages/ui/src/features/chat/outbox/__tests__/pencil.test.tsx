import {
  flush,
  LOCAL,
  reconnect,
  region,
  send,
  text,
  toast,
  type,
} from '@/features/sessions/runtime/__tests__/sessions-runtime-fixture';
import { PromptConnectionLost } from '@qlan-ro/mainframe-client-core';
import { ThreadPrimitive } from '@assistant-ui/react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { UserMessage } from '../../messages/UserMessage';
import { queuedMessageStatus, takeBackQueuedMessage } from '@/lib/api/chats';
import { keepUnsent } from '@/features/sessions/new-thread/unsent-in-chat';
import { deferred } from '../../controller/__tests__/acp-plane-kit';
import { readAll } from '../disk';
import { holdMove, moveOutboxRecords, releaseMove } from '../move-records';
import { useOutbox } from '../outbox';
import { acp, openChat, queue, startDaemon, stopDaemon, WORDS } from './every-send-kit';

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  startDaemon();
});
afterEach(() => {
  stopDaemon();
  vi.restoreAllMocks();
});

const records = () => useOutbox.getState().records;
const status = vi.mocked(queuedMessageStatus);
const take = vi.mocked(takeBackQueuedMessage);
const withdrawal = (withdrawn: string) => ({ code: -32800, data: { '_mainframe.dev': { withdrawn } } });

async function queued(extra?: ReactNode) {
  const chat = await openChat(true, extra);
  await type(WORDS);
  await send();
  const call = acp.promptCalls[1]!;
  const row = await queue(call);
  await act(async () => acp.emitQueueState(chat, [row]));
  return { chat, call, row };
}

async function pencil() {
  await act(async () => fireEvent.click(region('main').getByTestId('chat-queued-edit')));
  await flush();
}

it.each(['not_found', 'unknown', 'offline'] as const)(
  'restores a lost pencil reply after removed and %s',
  async (state) => {
    const { chat, call } = await queued();
    const reply = deferred<void>();
    take.mockImplementationOnce(async () => {
      await reply.promise;
      throw new Error('offline');
    });
    if (state === 'offline') status.mockRejectedValue(new Error('offline'));
    else status.mockResolvedValue({ state });
    await pencil();
    await waitFor(() => expect(take).toHaveBeenCalled());
    await act(async () => {
      call.refuse(withdrawal('removed'));
      acp.emitQueueState(chat, []);
    });
    await act(async () => reply.resolve());
    expect(text()).toBe(WORDS);
    expect(readAll()).toMatchObject([{ state: 'placed', message: { text: WORDS } }]);
  },
);

it.each(['not_found', 'unknown'] as const)('keeps the text when removed follows a lost reply and %s', async (state) => {
  const { chat, call } = await queued();
  take.mockRejectedValueOnce(new Error('offline'));
  status.mockResolvedValue({ state });
  await pencil();
  await act(async () => acp.emitQueueState(chat, []));
  if (state === 'not_found') await waitFor(() => expect(text()).toBe(WORDS), { timeout: 3500 });
  else await waitFor(() => expect(records()[0]?.state).toBe('uncertain'));
  await act(async () => call.refuse(withdrawal('removed')));
  expect(text()).toBe(WORDS);
  expect(readAll()).toMatchObject([{ state: 'placed', message: { text: WORDS } }]);
});

it('forgets a message removed elsewhere without a pencil request here', async () => {
  const { chat, call } = await queued();
  await act(async () => {
    call.refuse(withdrawal('removed'));
    acp.emitQueueState(chat, []);
  });
  expect(text()).toBe('');
  expect(records()).toEqual([]);
  expect(readAll()).toEqual([]);
});

it.each(['pending', 'disconnected'])('keeps a queued message on not_found while %s', async (prompt) => {
  const { chat, call, row } = await queued();
  take.mockResolvedValueOnce({ outcome: 'unknown' });
  status.mockResolvedValue({ state: 'queued', message: row });
  await pencil();
  await waitFor(() => expect(records()[0]?.inQueue).toBe(true));
  status.mockResolvedValue({ state: 'not_found' });
  await act(async () => {
    if (prompt === 'disconnected') call.refuse(new PromptConnectionLost());
    acp.emitQueueState(chat, []);
  });
  await reconnect();
  expect(records()).toMatchObject([{ state: 'uncertain', message: { text: WORDS } }]);
  expect(readAll()).toMatchObject([{ state: 'uncertain' }]);
});

async function heldEdit() {
  const { chat, call, row } = await queued();
  take.mockResolvedValueOnce({ outcome: 'unknown' });
  status.mockResolvedValue({ state: 'unknown' });
  await pencil();
  await act(async () => acp.emitQueueState(chat, []));
  await waitFor(() => expect(records()[0]?.state).toBe('uncertain'));
  await pencil();
  await waitFor(() => expect(text()).toBe(WORDS));
  const from = { workerId: records()[0]!.worker, chatId: chat };
  act(() => {
    keepUnsent(chat);
    holdMove('move', from);
  });
  return { from, call, row };
}

it.each(['session_cancel', 'closed', 'lost', 'delivered', 'removed', 'edited'])(
  'settles %s in the edited box when a move is cancelled',
  async (answer) => {
    const { call, row } = await heldEdit();
    if (answer === 'edited') await type('new draft');
    await act(async () => {
      if (answer === 'delivered' || answer === 'edited') call.insert(row.messageId);
      else call.refuse(answer === 'lost' ? new PromptConnectionLost() : withdrawal(answer));
    });
    const draft = answer === 'edited' ? 'new draft' : WORDS;
    expect(text()).toBe(draft);
    act(() => releaseMove('move'));
    await flush();
    if (answer === 'delivered') {
      expect(text()).toBe('');
      expect(toast.info).toHaveBeenCalledWith('This message was already sent', expect.anything());
      expect(readAll()).toEqual([]);
    } else {
      expect(text()).toBe(draft);
      if (answer === 'edited') expect(toast.info).toHaveBeenCalledWith('The earlier version was already sent.');
      expect(records()).toMatchObject([{ state: 'placed', message: { text: draft } }]);
      expect(readAll()[0]?.maybe).toBe(answer === 'lost' ? true : undefined);
    }
  },
);

it.each(['removed', 'earlier delivery'])('keeps the edited draft on %s when a move finishes', async (answer) => {
  const { call, row, from } = await heldEdit();
  await type('take this draft');
  await act(async () => {
    if (answer === 'removed') call.refuse(withdrawal('removed'));
    else call.insert(row.messageId);
  });
  const to = { workerId: 'other', chatId: 'there' };
  await act(async () => moveOutboxRecords(from, to, vi.fn(), 'move'));
  expect(readAll()).toMatchObject([{ chat: 'there', state: 'placed', message: { text: 'take this draft' } }]);
});

it('settles a delivery on its own worker when the move releases on another', async () => {
  const { call, row } = await heldEdit();
  await act(async () => call.insert(row.messageId));
  act(() => {
    setActiveDaemon({ ...LOCAL, id: 'other', kind: 'remote' });
    releaseMove('move');
  });
  expect(text()).toBe(WORDS);
  act(() => setActiveDaemon(LOCAL));
  await reconnect();
  expect(text()).toBe('');
  expect(readAll()).toEqual([]);
});

it('returns a steered message the agent has not read to the message box, below what is typed there', async () => {
  const { chat, row } = await queued(
    <ThreadPrimitive.Messages components={{ UserMessage, AssistantMessage: () => null }} />,
  );
  await act(async () => acp.emitQueueState(chat, [{ ...row, steered: true }]));
  await type('Next: the port');
  take.mockResolvedValueOnce({ outcome: 'cancelled', message: row });
  const takeBack = await screen.findByTestId('chat-user-message-take-back', {}, { timeout: 2000 });
  await act(async () => fireEvent.click(takeBack));
  await waitFor(() => expect(take).toHaveBeenCalled());
  await act(async () => acp.emitQueueState(chat, []));
  await waitFor(() => expect(text()).toBe(`Next: the port\n\n${WORDS}`));
  expect(screen.queryByTestId('chat-user-message-unread')).toBeNull();
});
