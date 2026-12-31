import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat, Project } from '@qlan-ro/mainframe-types';

vi.mock('../api', () => ({ getProjectBots: vi.fn() }));

import { getProjectBots } from '../api';
import { useChatsStore } from '../../store/chats';
import { useProjectsStore } from '../../store/projects';
import { useServersStore } from '../../store/servers';
import { useBots, useChatName, useLoadBots } from '../bot-names';

const chat = (id: string, projectId: string, title = 'Atlas') => ({ id, projectId, title }) as Chat;
const NAMES: Record<string, string> = { p: 'Northwind', q: 'Garden' };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getProjectBots).mockImplementation(
    async (id) => ({ bots: [{ id, name: 'Atlas', coordinator: true, chatId: `lead-${id}` }] }) as never,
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
  await waitFor(() => expect(result.current).toEqual(['Northwind / Atlas', 'Garden / Atlas', 'Plan']));
  expect(getProjectBots).toHaveBeenCalledTimes(2);
});

it('asks a project again only when one of its chats is new', async () => {
  const { result } = show();
  await waitFor(() => expect(result.current[1]).toBe('Garden / Atlas'));
  const { chats } = useChatsStore.getState();
  act(() => useChatsStore.setState({ chats: chats.map((c) => ({ ...c, displayStatus: 'working' as const })) }));
  expect(getProjectBots).toHaveBeenCalledTimes(2);
  act(() => useChatsStore.setState({ chats: [...chats, chat('new', 'q', 'New')] }));
  await waitFor(() => expect(getProjectBots).toHaveBeenCalledTimes(3));
  expect(getProjectBots).toHaveBeenLastCalledWith('q');
});

it('keeps the titles when the worker doesn’t answer, and drops the names of the last worker', async () => {
  const { result } = show();
  await waitFor(() => expect(result.current[0]).toBe('Northwind / Atlas'));
  vi.mocked(getProjectBots).mockRejectedValue(new Error('Not found'));
  act(() => useServersStore.setState({ activeId: 'v', status: { v: 'connected' } } as never));
  await waitFor(() => expect(getProjectBots).toHaveBeenCalledTimes(4));
  expect(result.current).toEqual(['Atlas', 'Atlas', 'Plan']);
});
