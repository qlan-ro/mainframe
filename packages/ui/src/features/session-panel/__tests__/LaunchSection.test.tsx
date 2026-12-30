/** The Launch section over the real launch, sandbox and layout stores; only the daemon's launch API is faked. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import { resetConsoleDrawers } from '@/features/run/console-drawer';
import { ConsoleDrawer } from '@/features/run/ConsoleDrawer';
import { useLayoutStore } from '@/store/layout';
import { closeLaunchPage, openLaunchPage } from '@/store/launch-pages';
import { useSandboxStore } from '@/store/sandbox';
import { LaunchSection } from '../LaunchSection';

const config = (name: string, preview = false) =>
  ({
    name,
    preview,
    port: null,
    url: null,
    runtimeExecutable: 'pnpm',
    runtimeArgs: [name],
  }) satisfies LaunchConfiguration;
const SCOPE = 'proj-1:/repo';
const start = fake.api.startLaunchConfig;
const stop = fake.api.stopLaunchConfig;

/** What the socket reports once the list is read. */
const report = (statuses: Record<string, LaunchProcessStatus>) =>
  act(() => useSandboxStore.setState({ processStatuses: { [SCOPE]: statuses } }));

async function renderRows(statuses: Record<string, LaunchProcessStatus> = {}, selected = 'dev server') {
  useSandboxStore.setState({ selectedConfigByScope: { [SCOPE]: selected } });
  render(<LaunchSection port={31415} />, { wrapper: TooltipProvider });
  const rows = await screen.findAllByTestId(/launch-row/);
  report(statuses);
  return rows;
}
const row = (name: string) => screen.getByTestId(`session-panel-launch-row-${name}`);
const tabs = () => useLayoutStore.getState().run?.panes.flatMap((pane) => pane.tabs) ?? [];

beforeEach(() => {
  vi.resetAllMocks();
  fake.identity = { projectId: 'proj-1', chatId: 'chat-9', noProject: false };
  const configs = [config('dev server'), config('preview-app', true), config('api'), config('worker')];
  fake.api.fetchLaunchConfigs.mockResolvedValue(configs);
  fake.api.fetchLaunchStatuses.mockResolvedValue({ statuses: {}, tunnelUrls: {}, effectivePath: '/repo' });
  useLayoutStore.setState({ layout: { top: ['chat'], topFlex: {} }, run: null });
  resetConsoleDrawers();
  useSandboxStore.setState({ processStatuses: {}, selectedConfigByScope: {} });
});

it('lists every configuration in order, with its state and what a click does', async () => {
  const rows = await renderRows({ 'preview-app': 'starting', api: 'running', worker: 'failed' }, 'api');
  expect(screen.getByRole('heading')).toHaveTextContent(/^Launch$/);
  expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
    'Start dev server',
    'Open console of preview-app, starting',
    'Open console of api, running',
    'Open console of worker, failed',
  ]);
  expect(screen.getAllByRole('button', { name: /^Stop / }).map((stop) => stop.getAttribute('aria-label'))).toEqual([
    'Stop preview-app',
    'Stop api',
  ]);
  expect(rows[1]).toContainElement(screen.getByTestId(/launch-spinner/));
  expect(rows[3]).toHaveTextContent('failed');
  fireEvent.click(row('worker'));
  expect(tabs()).toMatchObject([{ kind: 'console', config: 'worker' }]);
  expect(start).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Restart worker' }));
  await waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'worker', 'chat-9'));
});

it('starts a configuration for its chat, selects it, and opens a tab of its kind', async () => {
  await renderRows();
  // The glyph at the end is part of the row.
  fireEvent.click(screen.getByTestId('session-panel-launch-start-dev server'));
  await waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'dev server', 'chat-9'));
  fireEvent.click(screen.getByRole('button', { name: 'Start preview-app' }));
  await waitFor(() => expect(start).toHaveBeenLastCalledWith(31415, 'proj-1', 'preview-app', 'chat-9'));
  expect(stop).not.toHaveBeenCalled();
  expect(useSandboxStore.getState().selectedConfigByScope).toEqual({ [SCOPE]: 'preview-app' });
  expect(tabs()).toMatchObject([
    // A space in the id breaks the tab's webview label.
    { kind: 'console', config: 'dev server', id: expect.stringMatching(/^console-dev_server-\S+$/) },
    { kind: 'preview', config: 'preview-app' },
  ]);
});

it('opens the console of a live one, and neither stops, starts nor selects it', async () => {
  await renderRows({ api: 'running', 'preview-app': 'starting' });
  fireEvent.click(row('api'));
  expect(tabs()).toMatchObject([{ kind: 'console', config: 'api', scopeKey: SCOPE }]);
  fireEvent.click(row('preview-app'));
  fireEvent.click(row('api'));
  expect(tabs().map((tab) => tab.config)).toEqual(['api', 'preview-app']);
  // A preview's console is folded under its page until it is asked for.
  render(<ConsoleDrawer scopeKey={SCOPE} processName="preview-app" />);
  expect(screen.getByTestId('run-console-log-area')).toBeInTheDocument();
  expect(start).not.toHaveBeenCalled();
  expect(stop).not.toHaveBeenCalled();
  expect(useSandboxStore.getState().selectedConfigByScope).toEqual({ [SCOPE]: 'dev server' });
});

it('stops a live one from its own button, which hands the focus back to the row', async () => {
  await renderRows({ api: 'running' });
  const button = screen.getByRole('button', { name: 'Stop api' });
  expect(row('api')).not.toContainElement(button);
  button.focus();
  fireEvent.click(button);
  // Not the selected one (#206).
  await waitFor(() => expect(stop).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'api', 'chat-9'));
  expect(tabs()).toEqual([]);
  act(() => useSandboxStore.getState().setProcessStatus(SCOPE, 'api', 'stopped'));
  expect(screen.queryByRole('button', { name: 'Stop api' })).toBeNull();
  expect(row('api')).toHaveFocus();
});

it('does nothing without a chat, from which the daemon knows the worktree', async () => {
  fake.identity.chatId = undefined;
  const [first] = await renderRows({ api: 'running' });
  expect(first).toBeDisabled();
  fireEvent.click(first!);
  expect(screen.queryByRole('button', { name: 'Stop api' })).toBeNull();
  expect(start).not.toHaveBeenCalled();
});

it('stays away without a project, and asks for nothing', () => {
  fake.identity = { chatId: 'chat-9', noProject: true };
  render(<LaunchSection port={31415} />);
  expect(screen.queryByRole('region')).toBeNull();
  expect(fake.api.fetchLaunchConfigs).not.toHaveBeenCalled();
  expect(fake.api.fetchLaunchStatuses).not.toHaveBeenCalled();
});

it('stays away in a project that has no configurations', async () => {
  fake.api.fetchLaunchConfigs.mockResolvedValue([]);
  render(<LaunchSection port={31415} />);
  expect(screen.queryByRole('region')).toBeNull();
  await act(async () => {});
  expect(fake.api.fetchLaunchConfigs).toHaveBeenCalled();
  expect(screen.queryByRole('region')).toBeNull();
});

it('says so when the configurations could not be read, and reads them again', async () => {
  fake.api.fetchLaunchConfigs.mockRejectedValueOnce(new Error('offline'));
  render(<LaunchSection port={31415} />, { wrapper: TooltipProvider });
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('button', { name: 'Start api' })).toBeInTheDocument();
});

const secondList = () => {
  let answer!: { configs: (configs: LaunchConfiguration[]) => void; refuse: (error: Error) => void };
  fake.api.fetchLaunchConfigs.mockImplementationOnce(
    () => new Promise((configs, refuse) => (answer = { configs, refuse })),
  );
  return () => answer;
};
const rowNames = () => screen.queryAllByTestId(/launch-row/).map((el) => el.getAttribute('aria-label'));

it.each([
  ['project', { port: 31415, projectId: 'proj-2', chatId: 'chat-2' }],
  ['worker', { port: 31416, projectId: 'proj-1', chatId: 'chat-2' }],
])('shows nothing of the last session after a switch to another %s', async (_name, { port, ...next }) => {
  const view = render(<LaunchSection port={31415} />, { wrapper: TooltipProvider });
  await screen.findByRole('button', { name: 'Start api' });
  const answer = secondList();
  fake.identity = { ...next, noProject: false };
  view.rerender(<LaunchSection port={port} />);
  expect(screen.queryByRole('region')).toBeNull();
  await act(async () => answer().refuse(new Error('two previews')));
  expect(screen.getByText('Couldn’t load the launches')).toBeInTheDocument();
  expect(rowNames()).toEqual([]);
});

async function switchChat(statuses: Record<string, LaunchProcessStatus> = {}) {
  const view = render(<LaunchSection port={31415} />, { wrapper: TooltipProvider });
  await screen.findByRole('button', { name: 'Start api' });
  report(statuses);
  const answer = secondList();
  fake.identity = { projectId: 'proj-1', chatId: 'chat-2', noProject: false };
  view.rerender(<LaunchSection port={31415} />);
  return answer();
}

it('keeps the list over a switch to another chat of the project, and starts nothing from it', async () => {
  const answer = await switchChat({ worker: 'running' });
  expect(rowNames()).toHaveLength(4);
  fireEvent.click(row('api'));
  fireEvent.click(row('worker'));
  fireEvent.click(screen.getByRole('button', { name: 'Stop worker' }));
  expect(start).not.toHaveBeenCalled();
  expect(stop).not.toHaveBeenCalled();
  expect(tabs()).toEqual([]);

  fake.api.fetchLaunchConfigs.mockResolvedValue([config('docs')]);
  await act(async () => answer.configs([config('docs')]));
  expect(rowNames()).toEqual(['Start docs']);
  fireEvent.click(row('docs'));
  await waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'docs', 'chat-2'));
});

it('drops the kept list when the other chat’s could not be read', async () => {
  const answer = await switchChat();
  await act(async () => answer.refuse(new Error('two previews')));
  expect(screen.getByText('Couldn’t load the launches')).toBeInTheDocument();
  expect(rowNames()).toEqual([]);
});

it('drops the kept list once the other chat’s takes long', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
  try {
    await switchChat();
    expect(rowNames()).toHaveLength(4);
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByRole('region')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('keeps the list when reading it again fails', async () => {
  await renderRows();
  fake.api.fetchLaunchConfigs.mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(row('api'));
  await waitFor(() => expect(fake.api.fetchLaunchConfigs).toHaveBeenCalledTimes(2));
  await act(async () => {});
  expect(row('api')).toBeInTheDocument();
});

it('still lists and stops a live server whose configurations were deleted with its worktree', async () => {
  const web = (status: LaunchProcessStatus) => ({ statuses: { web: status }, tunnelUrls: {}, effectivePath: '/repo' });
  fake.api.fetchLaunchConfigs.mockRejectedValue(new Error('Worktree missing'));
  fake.api.fetchLaunchStatuses.mockResolvedValue(web('running'));
  render(<LaunchSection port={31415} />, { wrapper: TooltipProvider });
  const button = await screen.findByRole('button', { name: 'Stop web' });
  fake.api.fetchLaunchStatuses.mockResolvedValue(web('stopped'));
  fireEvent.click(button);
  await waitFor(() => expect(stop).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1', 'web', 'chat-9'));
  expect(await screen.findByText('Couldn’t load the launches')).toBeInTheDocument();
});

const script = (title: string, start: boolean, folder?: string): LaunchConfiguration => ({
  ...config(folder ? `${title} ${folder}` : title),
  source: { file: 'package.json', title, folder, start },
});

it('lists what starts something in a project without a launch file, and every script on request', async () => {
  const service = {
    ...config('postgres compose.yaml'),
    source: { file: 'compose.yaml', title: 'postgres', start: true },
  };
  const scripts = [script('dev', true, 'apps/web'), script('build', false), script('test', false)];
  fake.api.fetchLaunchConfigs.mockResolvedValue([...scripts, service]);
  await renderRows({ test: 'failed' });
  const names = () => screen.getAllByTestId(/launch-row/).map((each) => each.getAttribute('aria-label'));
  const short = ['Start dev apps/web', 'Open console of test, failed', 'Start postgres compose.yaml'];
  expect(names()).toEqual(short);
  expect(screen.getByText('From package.json and compose.yaml')).toBeInTheDocument();
  expect(start).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'All 3 scripts…' }));
  expect(names()).toContain('Start build');
  fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }));
  expect(names()).toEqual(short);
});

it('turns the console of a script into its page once it prints an address, and back for the next run', async () => {
  fake.api.fetchLaunchConfigs.mockResolvedValue([script('dev', true)]);
  await renderRows();
  fireEvent.click(row('dev'));
  await waitFor(() => expect(start).toHaveBeenCalled());
  report({ dev: 'running' });
  expect(tabs()).toMatchObject([{ kind: 'console', config: 'dev' }]);
  act(() => openLaunchPage(SCOPE, 'dev', 5173));
  expect(tabs()).toMatchObject([{ kind: 'preview', config: 'dev', port: 5173 }]);
  act(() => closeLaunchPage(SCOPE, 'dev'));
  expect(tabs()).toMatchObject([{ kind: 'console', config: 'dev' }]);
});
