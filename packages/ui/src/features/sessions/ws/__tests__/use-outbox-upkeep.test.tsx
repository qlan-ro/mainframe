/**
 * A client that was offline when a project was removed got no `chat.ended`:
 * once it is connected again, what it held for a session that is gone goes too.
 */
import { useOutbox } from '@/features/chat/outbox/outbox';
import { hold as holdIn, onDisk, resetOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { act, cleanup, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const { ws, chatExists } = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    chatExists: vi.fn(),
    ws: {
      connected: true,
      listeners,
      subscribeConnection: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
  };
});
vi.mock('../../../../lib/daemon/ws-client', () => ({ daemonWs: ws }));
vi.mock('@/lib/api/chats', () => ({ chatExists }));
vi.mock('../../runtime/daemon-port-context', () => ({ useDaemonPort: () => 1 }));

import { ApiRequestError } from '@/lib/api/http';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { handoffDraft, stashedChats } from '@/features/chat/runtime/draft-stash';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { useOutboxUpkeep } from '../use-outbox-upkeep';

const LOCAL = getActiveDaemon();
const PAIRED = { ...LOCAL, id: 'paired', kind: 'remote' as const };
const ANOTHER = { ...PAIRED, id: 'another' };
const hold = (chatId: string) =>
  holdIn(chatId, { messageId: `m-${chatId}`, content: 'held', timestamp: '2026-11-24T10:00:01Z' });
const heldChats = () => useOutbox.getState().records.map(({ chat }) => chat);
async function connect(connected: boolean) {
  ws.connected = connected;
  await act(async () => ws.listeners.forEach((listener) => listener()));
}

beforeEach(() => {
  vi.clearAllMocks();
  resetOutbox();
  forgetWorkers(() => true);
  setActiveDaemon(PAIRED);
  ws.connected = true;
  chatExists.mockImplementation(async (chatId: string) => !chatId.startsWith('gone'));
});

it('drops the held rows of gone sessions, on opening and on every reconnect, and keeps the others', async () => {
  hold('gone');
  hold('here');
  renderHook(() => useOutboxUpkeep());
  await act(async () => {});
  expect(heldChats()).toEqual(['here']);

  hold('gone-later');
  await connect(false);
  expect(chatExists.mock.calls).toEqual([['gone'], ['here']]);
  await connect(true);
  expect(heldChats()).toEqual(['here']);
  expect(onDisk()).toContain('m-here');
  expect(onDisk()).not.toContain('m-gone');
});

it('drops the half-written messages of gone sessions, on this machine’s daemon too', async () => {
  for (const daemon of [LOCAL, PAIRED]) {
    setActiveDaemon(daemon);
    for (const id of ['gone', 'here', '__LOCALID_1']) handoffDraft(id, { text: id, attachments: [] });
    renderHook(() => useOutboxUpkeep());
    await act(async () => {});
    expect(stashedChats()).toEqual(['here', '__LOCALID_1']);
    cleanup();
  }
  expect(chatExists).not.toHaveBeenCalledWith('__LOCALID_1');
});

it.each<[why: string, asked: boolean, arrange: () => void]>([
  ['the daemon is unreachable', true, () => chatExists.mockRejectedValue(new TypeError('Failed to fetch'))],
  ['the daemon failed', true, () => chatExists.mockRejectedValue(new ApiRequestError('boom', [], 500))],
  // Another data directory on this machine answers as the same daemon.
  ['the daemon is on this machine', false, () => (setActiveDaemon(LOCAL), hold('gone-local'))],
  ['another daemon holds them', false, () => setActiveDaemon(ANOTHER)],
  [
    'the daemon was switched before the answer',
    true,
    () => chatExists.mockImplementation(async () => (setActiveDaemon(ANOTHER), false)),
  ],
])('keeps held rows when %s', async (_why, asked, arrange) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  hold('gone');
  arrange();
  const held = heldChats();
  renderHook(() => useOutboxUpkeep());
  await act(async () => {});
  expect(chatExists).toHaveBeenCalledTimes(asked ? 1 : 0);
  expect(heldChats()).toEqual(held);
});

vi.mock('@/lib/api/worker-id', () => ({ readWorkerId: async () => 'mac' }));
it('prunes offline local deletions only for the same database', async () => {
  const { nameWorkerDatabase } = await import('@/lib/daemon/worker-database');
  setActiveDaemon(LOCAL);
  nameWorkerDatabase('other');
  hold('gone-other');
  nameWorkerDatabase('mac');
  hold('gone-mac');
  renderHook(() => useOutboxUpkeep());
  await act(async () => {});
  expect(heldChats()).toEqual(['gone-other']);
  nameWorkerDatabase(null);
});
