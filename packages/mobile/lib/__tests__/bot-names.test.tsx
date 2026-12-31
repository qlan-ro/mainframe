import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type { Chat, Project } from '@qlan-ro/mainframe-types';

vi.mock('../api', () => ({ getProjectBots: vi.fn() }));

import { getProjectBots } from '../api';
import { useChatsStore } from '../../store/chats';
import { useProjectsStore } from '../../store/projects';
import { useServersStore } from '../../store/servers';
import { RETRY_MS, useBots, useChatName, useLoadBots } from '../bot-names';

const chat = (id: string, projectId: string, title = 'Coordinator') => ({ id, projectId, title }) as Chat;
const NAMES: Record<string, string> = { p: 'Northwind', q: 'Garden' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getProjectBots).mockImplementation(
    async (id) => ({ bots: [{ id, name: 'Coordinator', coordinator: true, chatId: `lead-${id}` }] }) as never,
  );
  useBots.setState({ bots: new Map() });
  useProjectsStore.setState({ projects: Object.entries(NAMES).map(([id, name]) => ({ id, name }) as Project) });
  useChatsStore.setState({ chats: [chat('lead-p', 'p'), chat('lead-q', 'q'), chat('plan', 'p', 'Plan')] });
  useServersStore.setState({ activeId: 'w', status: { w: 'connected' } } as never);
});

const show = () =>
  renderHook(() => {
    useLoadBots();
    const nameOf = useChatName();
    return useChatsStore((s) => s.chats).map(nameOf);
  });

it('tells the coordinators of two projects apart, and leaves other sessions their titles', async () => {
  const { result } = show();
  await waitFor(() => expect(result.current).toEqual(['Northwind / Coordinator', 'Garden / Coordinator', 'Plan']));
  expect(getProjectBots).toHaveBeenCalledTimes(2);
});

it('gives a bot without a project its name, which stands without one', async () => {
  vi.mocked(getProjectBots).mockResolvedValue({
    bots: [{ id: 'finch', name: 'Finch', coordinator: false, chatId: 'direct' }],
  } as never);
  useChatsStore.setState({ chats: [chat('direct', 'mainframe-no-project', 'Old title')] });
  const { result } = show();
  await waitFor(() => expect(result.current).toEqual(['Finch']));
  expect(getProjectBots).toHaveBeenCalledExactlyOnceWith('mainframe-no-project');
});

it('asks a project again only when one of its chats is new', async () => {
  const { result } = show();
  await waitFor(() => expect(result.current[1]).toBe('Garden / Coordinator'));
  const { chats } = useChatsStore.getState();
  act(() => useChatsStore.setState({ chats: chats.map((c) => ({ ...c, displayStatus: 'working' as const })) }));
  expect(getProjectBots).toHaveBeenCalledTimes(2);
  act(() => useChatsStore.setState({ chats: [...chats, chat('new', 'q', 'New')] }));
  await waitFor(() => expect(getProjectBots).toHaveBeenCalledTimes(3));
  expect(getProjectBots).toHaveBeenLastCalledWith('q');
});

it('keeps the titles when the worker doesn’t answer, and drops the names of the last worker', async () => {
  const { result } = show();
  await waitFor(() => expect(result.current[0]).toBe('Northwind / Coordinator'));
  vi.mocked(getProjectBots).mockRejectedValue(new Error('Not found'));
  await act(async () => useServersStore.setState({ activeId: 'v', status: { v: 'connected' } } as never));
  await waitFor(() => expect(getProjectBots).toHaveBeenCalledTimes(4));
  expect(result.current).toEqual(['Coordinator', 'Coordinator', 'Plan']);
});

it('keeps the names while the same worker is away', async () => {
  const { result } = show();
  await waitFor(() => expect(result.current[1]).toBe('Garden / Coordinator'));
  await act(async () => useServersStore.setState({ status: { w: 'disconnected' } } as never));
  expect(result.current).toEqual(['Northwind / Coordinator', 'Garden / Coordinator', 'Plan']);
});

it.each([
  ['asks again after a read that failed, though not at once', new Error('Network request failed'), 4],
  ['asks a worker too old to have bots only once', new ApiRequestError('HTTP 404', [], 404), 2],
])('%s', async (_, failure, reads) => {
  vi.useFakeTimers();
  try {
    vi.mocked(getProjectBots).mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);
    const { result } = show();
    const listChanges = () => act(() => useChatsStore.setState(({ chats }) => ({ chats: [...chats] })));
    await act(() => vi.advanceTimersByTimeAsync(RETRY_MS - 1));
    listChanges();
    expect(getProjectBots).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(getProjectBots).toHaveBeenCalledTimes(reads);
    expect(result.current[0]).toBe(reads === 4 ? 'Northwind / Coordinator' : 'Coordinator');
  } finally {
    vi.useRealTimers();
  }
});
