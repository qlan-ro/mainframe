/** My Work on the rail (D53, J12): the personal assistant, never created on a shared project workspace. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { TooltipProvider } from '@/components/ui/tooltip';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { buildLocalTarget } from '@/lib/daemon/local-target';
import { resetBotDirectories } from '@/features/projects/bot-directory';
import { usePlacement } from '@/features/projects/placement/placement-store';
import { useUiPrefs } from '@/store/ui-prefs';

const { projectBots, openSessionById, aui, switchTo } = vi.hoisted(() => ({
  projectBots: { list: vi.fn(), open: vi.fn(), create: vi.fn() },
  openSessionById: vi.fn(() => true),
  aui: { remoteId: undefined as string | undefined },
  switchTo: vi.fn(),
}));
vi.mock('@/lib/api/project-bots', () => ({ projectBots }));
vi.mock('@/lib/session-nav', () => ({ openSessionById, openSessionOn: vi.fn() }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (s: unknown) => unknown) => select({ threadListItem: { remoteId: aui.remoteId } }),
}));
vi.mock('@/lib/host', () => ({ useHost: () => ({ updates: { onStatus: () => Promise.resolve(() => undefined) } }) }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/features/daemon/DaemonSwitcher', () => ({ DaemonSwitcher: () => null }));
vi.mock('@/features/daemon/active-daemon-context', () => ({ useDaemonSwitch: () => switchTo }));
vi.mock('@/features/daemon/use-daemon-registry', () => ({
  useRemoteDaemons: () => [],
  peekRemoteDaemons: () => [],
  daemonTarget: (id: string) => Promise.resolve(id === 'local' ? buildLocalTarget(31415) : undefined),
}));

import { NavRail } from '../NavRail';

const assistant: BotDirectory = {
  revision: 1,
  projectInstructions: '',
  myInstructions: '',
  bots: [
    {
      id: 'assistant',
      name: 'Assistant',
      coordinator: true,
      instructions: '',
      skills: [],
      delegation: 'ask',
      adapterId: 'claude',
      model: null,
      chatId: null,
      shared: false,
      memory: '',
      removedAt: null,
    },
  ],
};
const myWork = () => screen.getByTestId('shell-rail-my-work');
const renderRail = () => render(<NavRail />, { wrapper: TooltipProvider });
const workspace = () =>
  setActiveDaemon({ id: 'workspace:w1', kind: 'remote', label: 'Northwind', baseUrl: 'https://w', token: 't' });

beforeEach(() => {
  vi.clearAllMocks();
  resetBotDirectories();
  aui.remoteId = undefined;
  usePlacement.setState({ pins: {}, opened: {}, assistantWorker: undefined, defaultWorker: undefined });
  useUiPrefs.setState({ sidebarView: 'chats', sidebarVisible: false });
  setActiveDaemon(buildLocalTarget(31415));
  projectBots.list.mockResolvedValue(assistant);
  projectBots.open.mockResolvedValue({ id: 'chat-assistant' });
});
afterEach(() => setActiveDaemon(buildLocalTarget(0)));

it('sits right after Chats, once, beside the rail’s existing views and no search shortcut', () => {
  renderRail();
  const names = Array.from(
    screen.getByTestId('shell-rail').querySelectorAll('button[data-testid^="shell-rail-"]'),
    (b) => b.getAttribute('aria-label'),
  );
  expect(names.slice(0, 6)).toEqual(['Chats', 'My Work', 'Tasks', 'Automations', 'Setup Advisor', 'Switch to dark']);
  expect(screen.getAllByRole('button', { name: 'My Work' })).toHaveLength(1);
  expect(screen.queryByRole('button', { name: /search/i })).toBeNull();
});

it('opens the personal assistant with the sidebar collapsed, and the same one again on a second click', async () => {
  renderRail();
  fireEvent.click(myWork());
  await waitFor(() => expect(openSessionById).toHaveBeenCalledWith('chat-assistant'));
  fireEvent.click(myWork());
  await waitFor(() => expect(openSessionById).toHaveBeenCalledTimes(2));

  expect(projectBots.open.mock.calls.map(([, project, bot]) => [project, bot])).toEqual([
    [MY_WORK, 'assistant'],
    [MY_WORK, 'assistant'],
  ]);
  expect(openSessionById.mock.calls).toEqual([['chat-assistant'], ['chat-assistant']]);
  expect(projectBots.create).not.toHaveBeenCalled();
  expect(useUiPrefs.getState().sidebarVisible).toBe(false);
});

it.each([
  ['another conversation', 'chat-other', false],
  ['the assistant’s conversation', 'chat-assistant', true],
])('with %s open, is pressed: %s', async (_name, open, pressed) => {
  projectBots.list.mockResolvedValue({ ...assistant, bots: [{ ...assistant.bots[0]!, chatId: 'chat-assistant' }] });
  aui.remoteId = open;
  renderRail();
  await waitFor(() => expect(projectBots.list).toHaveBeenCalledWith(31415, MY_WORK));
  await waitFor(() => expect(myWork().getAttribute('aria-pressed')).toBe(pressed ? 'true' : null));
});

it.each<[string, string | undefined, string | null]>([
  ['offers a switch to the paired personal worker', undefined, 'Switch to This Mac'],
  ['points at Account and workers when that worker is unpaired', 'ssh:gone', null],
])('on a shared project workspace, explains and %s', async (_name, assistantWorker, action) => {
  usePlacement.setState({ assistantWorker });
  act(workspace);
  renderRail();
  fireEvent.click(myWork());

  const note = await screen.findByTestId('shell-rail-my-work-unavailable');
  expect(note).toHaveTextContent('My Work is personal');
  expect(projectBots.list).not.toHaveBeenCalled();
  expect(projectBots.open).not.toHaveBeenCalled();
  if (!action) {
    expect(note).toHaveTextContent('Choose a personal worker in Account and workers.');
    return expect(screen.queryByTestId('shell-rail-my-work-switch')).toBeNull();
  }
  fireEvent.click(screen.getByRole('button', { name: action }));
  await waitFor(() => expect(switchTo).toHaveBeenCalledWith(expect.objectContaining({ id: 'local', kind: 'local' })));
  expect(projectBots.open).not.toHaveBeenCalled();
});
