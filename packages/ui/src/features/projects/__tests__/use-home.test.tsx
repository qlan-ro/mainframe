/** Home (D59): the personal assistant from any worker, and never one created on a shared project worker. */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { buildLocalTarget } from '@/lib/daemon/local-target';
import { resetBotDirectories } from '../bot-directory';
import { usePlacement } from '../placement/placement-store';

const { projectBots, openSessionById, openSessionOn, aui, switchTo, workerApi } = vi.hoisted(() => ({
  projectBots: { list: vi.fn(), open: vi.fn(), create: vi.fn() },
  openSessionById: vi.fn(() => true),
  openSessionOn: vi.fn(async () => true),
  aui: { remoteId: undefined as string | undefined },
  switchTo: vi.fn(),
  workerApi: vi.fn(),
}));
vi.mock('@/lib/api/project-bots', () => ({ projectBots }));
vi.mock('@/lib/session-nav', () => ({ openSessionById, openSessionOn }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (s: unknown) => unknown) => select({ threadListItem: { remoteId: aui.remoteId } }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/daemon/active-daemon-context', () => ({ useDaemonSwitch: () => switchTo }));
vi.mock('@/features/daemon/use-daemon-registry', () => ({
  useRemoteDaemons: () => [],
  peekRemoteDaemons: () => [],
  daemonTarget: (id: string) => Promise.resolve(id === 'local' ? buildLocalTarget(31415) : undefined),
}));
vi.mock('../placement/worker-client', async (original) => ({
  ...(await original<typeof import('../placement/worker-client')>()),
  workerApi,
}));

import { useHome } from '../use-home';

const coordinator = { id: 'assistant', name: 'Assistant', coordinator: true, adapterId: 'claude', chatId: null };
const directory = (chatId: string | null = null) =>
  ({ revision: 1, bots: [{ ...coordinator, chatId }] }) as unknown as BotDirectory;
const shared = () =>
  setActiveDaemon({ id: 'workspace:w1', kind: 'remote', label: 'Northwind', baseUrl: 'https://w', token: 't' });

beforeEach(() => {
  vi.clearAllMocks();
  resetBotDirectories();
  aui.remoteId = undefined;
  usePlacement.setState({ pins: {}, opened: {}, assistantWorker: undefined, defaultWorker: undefined });
  setActiveDaemon(buildLocalTarget(31415));
  projectBots.list.mockResolvedValue(directory());
  projectBots.open.mockResolvedValue({ id: 'chat-assistant' });
  switchTo.mockImplementation((target) => setActiveDaemon(target));
  workerApi.mockResolvedValue({
    label: 'This Mac',
    directory: async () => directory(),
    open: async () => ({ id: 'chat-assistant' }),
    chat: async () => ({ id: 'chat-assistant', noProject: true }),
  });
});
afterEach(() => setActiveDaemon(buildLocalTarget(0)));

it('opens the personal assistant, and the same one again', async () => {
  const { result } = renderHook(useHome);
  await act(() => result.current.open());
  await act(() => result.current.open());
  expect(projectBots.open.mock.calls.map(([, project, bot]) => [project, bot])).toEqual([
    [NO_PROJECT, 'assistant'],
    [NO_PROJECT, 'assistant'],
  ]);
  expect(openSessionById.mock.calls).toEqual([
    ['chat-assistant', expect.any(Function)],
    ['chat-assistant', expect.any(Function)],
  ]);
});

it.each([
  ['chat-finch', false],
  ['chat-assistant', true],
])('with %s open, is selected: %s', async (open, selected) => {
  const finch = { ...coordinator, id: 'finch', name: 'Finch', coordinator: false, chatId: 'chat-finch' };
  projectBots.list.mockResolvedValue({ bots: [...directory('chat-assistant').bots, finch] });
  aui.remoteId = open;
  const { result } = renderHook(useHome);
  await waitFor(() => expect(projectBots.list).toHaveBeenCalledWith(31415, NO_PROJECT));
  await act(async () => {});
  expect(result.current.selected).toBe(selected);
});

it('goes to the person’s own worker from a shared one, asking the shared one for nothing', async () => {
  shared();
  const { result } = renderHook(useHome);
  await act(() => result.current.open());
  expect(switchTo).toHaveBeenCalledWith(expect.objectContaining({ id: 'local' }), undefined);
  expect(openSessionOn).toHaveBeenCalledWith('local', 'chat-assistant', expect.any(Function));
  expect(projectBots.open).not.toHaveBeenCalled();
  expect(projectBots.list.mock.calls.filter(([port]) => port !== 31415)).toEqual([]);
  expect(workerApi.mock.calls.every(([id]) => id === 'local')).toBe(true);
});

it('stays put when that worker is no longer paired', async () => {
  usePlacement.setState({ assistantWorker: 'ssh:gone' });
  shared();
  const { result } = renderHook(useHome);
  await act(() => result.current.open());
  expect(switchTo).not.toHaveBeenCalled();
  expect(openSessionOn).not.toHaveBeenCalled();
  expect(projectBots.open).not.toHaveBeenCalled();
});
