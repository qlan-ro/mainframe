/** The Launch section over the real launch, sandbox and layout stores; only the daemon's launch API is faked. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { LaunchConfiguration, LaunchProcessStatus } from '@qlan-ro/mainframe-types';
import { beforeEach, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  identity: {} as { projectId?: string; chatId?: string; noProject: boolean },
  api: {
    startLaunchConfig: vi.fn(),
    stopLaunchConfig: vi.fn(),
    fetchLaunchConfigs: vi.fn(),
    fetchLaunchStatuses: vi.fn(),
  },
}));
vi.mock('@/lib/api/launch', () => fake.api);
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => fake.identity }));

import { TooltipProvider } from '@/components/ui/tooltip';
import { useLayoutStore } from '@/store/layout';
import { useSandboxStore } from '@/store/sandbox';
import { LaunchSection } from '../LaunchSection';

const config = (name: string, preview = false) => ({ name, preview, port: null }) as LaunchConfiguration;
const SCOPE = 'proj-1:/repo';
const start = fake.api.startLaunchConfig;
const stop = fake.api.stopLaunchConfig;

async function renderRows(statuses: Record<string, LaunchProcessStatus> = {}, selected = 'dev server') {
  useSandboxStore.setState({ processStatuses: { [SCOPE]: statuses }, selectedConfigByScope: { [SCOPE]: selected } });
  render(<LaunchSection port={31415} />, { wrapper: TooltipProvider });
  return screen.findAllByRole('button');
}

beforeEach(() => {
  vi.resetAllMocks();
  fake.identity = { projectId: 'proj-1', chatId: 'chat-9', noProject: false };
  const configs = [config('dev server'), config('preview-app', true), config('api'), config('worker')];
  fake.api.fetchLaunchConfigs.mockResolvedValue(configs);
  fake.api.fetchLaunchStatuses.mockResolvedValue({ statuses: {}, tunnelUrls: {}, effectivePath: '/repo' });
  useLayoutStore.setState({ layout: { top: ['chat'], topFlex: {} }, run: null });
});

it('lists every configuration in order, with its state and what a click does', async () => {
  const rows = await renderRows({ 'preview-app': 'starting', api: 'running', worker: 'failed' }, 'api');
  expect(screen.getByRole('heading')).toHaveTextContent(/^Launch$/);
  expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
    'Start dev server',
    'Stop preview-app, starting',
    'Stop api, running',
    'Start worker, failed',
  ]);
  expect(rows[1]).toContainElement(screen.getByTestId(/launch-spinner/));
  expect(rows[3]).toHaveTextContent('failed');
  // The selected one is in bold.
  expect(rows.map((row) => row.querySelector('.font-semibold')?.textContent)).toEqual([
    undefined,
    undefined,
    'api',
    undefined,
  ]);
});

it('starts a configuration for its chat, selects it, and opens a tab of its kind, or stops a live one', async () => {
  await renderRows({ api: 'running' });
  // The glyph at the end is part of the row.
  fireEvent.click(screen.getByTestId('session-panel-launch-start-dev server'));
  await waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'dev server', 'chat-9'));
  fireEvent.click(screen.getByRole('button', { name: 'Start preview-app' }));
  await waitFor(() => expect(start).toHaveBeenLastCalledWith(31415, 'proj-1', 'preview-app', 'chat-9'));
  expect(stop).not.toHaveBeenCalled();
  // Not the selected one (#206).
  fireEvent.click(screen.getByRole('button', { name: 'Stop api, running' }));
  await waitFor(() => expect(stop).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'api', 'chat-9'));
  expect(start).toHaveBeenCalledTimes(2);
  expect(useSandboxStore.getState().selectedConfigByScope).toEqual({ [SCOPE]: 'preview-app' });
  expect(useLayoutStore.getState().run?.panes.flatMap((pane) => pane.tabs)).toMatchObject([
    // A space in the id breaks the tab's webview label.
    { kind: 'console', config: 'dev server', id: expect.stringMatching(/^console-dev_server-\S+$/) },
    { kind: 'preview', config: 'preview-app' },
  ]);
});

it('does nothing without a chat, from which the daemon knows the worktree', async () => {
  fake.identity.chatId = undefined;
  const [row] = await renderRows();
  expect(row).toBeDisabled();
  fireEvent.click(row!);
  expect(start).not.toHaveBeenCalled();
});

it('says why there is nothing to launch, and asks for nothing without a project', async () => {
  fake.identity = { chatId: 'chat-9', noProject: true };
  const { unmount } = render(<LaunchSection port={31415} />);
  const label = () => screen.getByTestId('session-panel-launch-empty').textContent;
  expect(label()).toBe('Launch isn’t available for a chat with no project.');
  expect(fake.api.fetchLaunchConfigs).not.toHaveBeenCalled();
  expect(fake.api.fetchLaunchStatuses).not.toHaveBeenCalled();
  unmount();

  fake.identity = { projectId: 'proj-1', chatId: 'chat-9', noProject: false };
  fake.api.fetchLaunchConfigs.mockResolvedValue([]);
  render(<LaunchSection port={31415} />);
  await waitFor(() => expect(fake.api.fetchLaunchConfigs).toHaveBeenCalled());
  expect(label()).toBe('No Launch Configurations');
});
