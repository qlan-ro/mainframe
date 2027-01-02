import { beforeEach, expect, it, vi } from 'vitest';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type { Chat } from '@qlan-ro/mainframe-types';

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));
vi.mock('expo-secure-store', () => ({}));
const worker = vi.hoisted(() => ({ readChatOn: vi.fn(), projectPathOn: vi.fn(async () => '/garden') }));
vi.mock('../../worker-projects', () => worker);

const { useChatsStore } = await import('../../../store/chats');
const { chatLocator, watchChatPlace } = await import('../chat-place');

const server = { id: 'studio', label: 'Studio', host: 'studio.example', pairedAt: 0 };
const chat = { id: 'c1', projectId: 'p1', adapterId: 'claude', status: 'active' } as Chat;

beforeEach(() => void vi.clearAllMocks());

it('finds the chat where its worker has it now, in its worktree or its project', async () => {
  const locate = chatLocator(server, 'c1', vi.fn());
  const moved = { ...chat, adapterId: 'codex', worktreePath: '/garden/.worktrees/fix' };
  worker.readChatOn.mockResolvedValueOnce(chat).mockResolvedValueOnce(moved).mockResolvedValueOnce(chat);
  expect(await locate()).toEqual({ chat, cwd: '/garden' });
  expect(await locate()).toEqual({ chat: moved, cwd: '/garden/.worktrees/fix' });
  expect((await locate()).cwd).toBe('/garden');
  expect(worker.readChatOn).toHaveBeenCalledWith(server, 'c1');
  expect(worker.projectPathOn).toHaveBeenCalledTimes(1);
});

it.each<[string, () => unknown, boolean]>([
  ['archived', () => worker.readChatOn.mockResolvedValue({ ...chat, status: 'archived' }), true],
  ['deleted', () => worker.readChatOn.mockRejectedValue(new ApiRequestError('no', [], 404)), true],
  ['out of reach', () => worker.readChatOn.mockRejectedValue(new Error('network')), false],
])('tells a chat that is gone from a worker that is: %s', async (_, happen, gone) => {
  happen();
  const left = vi.fn();
  const error: unknown = await chatLocator(server, 'c1', left)().catch((reason: unknown) => reason);
  expect(error instanceof NotSentError).toBe(gone);
  expect(left).toHaveBeenCalledTimes(gone ? 1 : 0);
});

it('hears of a move, and of nothing else', () => {
  const store = useChatsStore.getState();
  store.setChats([chat, { ...chat, id: 'c2' }]);
  const moved = vi.fn();
  const stop = watchChatPlace('c1', moved);
  store.updateChat({ id: 'c1', title: 'Renamed' });
  store.updateChat({ id: 'c2', adapterId: 'codex' });
  expect(moved).not.toHaveBeenCalled();
  store.updateChat({ id: 'c1', adapterId: 'codex' });
  store.updateChat({ id: 'c1', worktreePath: '/garden/.worktrees/fix' });
  expect(moved).toHaveBeenCalledTimes(2);
  stop();
  store.updateChat({ id: 'c1', adapterId: 'claude' });
  expect(moved).toHaveBeenCalledTimes(2);
});
