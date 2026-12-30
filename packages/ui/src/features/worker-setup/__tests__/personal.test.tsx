import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { TerminalHandlers } from '@qlan-ro/mainframe-types';
import { resetHostForTesting } from '@/lib/host';
import {
  fakeNetwork,
  fakeServer,
  nativeError,
  press,
  renderWizard,
  reset,
  saved,
  stepState,
  type User,
} from './fixture';
import { UnfinishedSetups } from '../UnfinishedSetups';
import { openWorkerSetup } from '../view';
import { SetupWizard } from '../WorkerSetupHost';

beforeAll(async () => void (await SetupWizard.load()));

const session = vi.hoisted(() => ({ open: vi.fn(async (_: unknown) => {}) }));
vi.mock('@/features/sessions/new-thread/use-open-new-thread-draft', () => ({
  useOpenNewThreadDraft: () => session.open,
}));
const term = vi.hoisted(() => ({ exit: () => {} }));
vi.mock('@/features/terminal/TerminalInstance', () => ({ TerminalInstance: () => <div data-testid="terminal" /> }));
vi.mock('@/features/terminal/terminal-cache-lifecycle', () => ({ disposeCachedTerminal: vi.fn() }));
vi.mock('@/features/terminal/create-terminal', () => ({
  attachTerminal: async (open: (id: string, handlers: TerminalHandlers) => Promise<unknown>, onExit: () => void) => {
    term.exit = onExit;
    await open('term', { onData: () => {}, onExit: () => {} });
    return 'term';
  },
}));

beforeEach(() => {
  localStorage.clear();
  fakeNetwork();
});
afterEach(() => {
  reset();
  cleanup();
  resetHostForTesting();
  vi.unstubAllGlobals();
  session.open.mockClear();
});

async function start(user: User, login = 'dev@box') {
  await user.type(screen.getByLabelText('Server'), login);
  await user.type(screen.getByLabelText(/Name/), 'Build box');
  await press(user, 'Set up worker');
}

it.each([
  ['connect', 'checkServer', []],
  ['install', 'install', ['checkServer']],
  ['pair', 'start', ['checkServer', 'install']],
  ['providers', 'providers', ['checkServer', 'install', 'start']],
] as const)('a failure at %s says why and Retry goes on from there', async (step, command, earlier) => {
  const { workers, host } = fakeServer();
  workers[command].mockRejectedValueOnce(nativeError);
  const user = renderWizard();
  await start(user);

  expect(await screen.findByRole('alert')).toHaveTextContent(nativeError.message);
  expect(stepState(step)).toBe('failed');
  await press(user, 'Retry');

  expect(await screen.findByText('Build box is ready')).toBeVisible();
  for (const done of earlier) expect(workers[done]).toHaveBeenCalledOnce();
  expect(await host.daemons.list()).toMatchObject([{ id: 'ssh:alpha', host: 'dev@box', label: 'Build box' }]);
});

it('never shows raw output from a failed command', async () => {
  const { workers } = fakeServer();
  workers.install.mockRejectedValueOnce(new Error('confidential response'));
  await start(renderWizard());
  expect(await screen.findByRole('alert')).not.toHaveTextContent('confidential');
});

it('setup continues after closing without saving secrets', async () => {
  const { workers } = fakeServer();
  let installed!: () => void;
  workers.install.mockImplementationOnce(() => new Promise((done) => (installed = done)));
  const user = renderWizard();
  await start(user);
  await waitFor(() => expect(stepState('install')).toBe('running'));
  await press(user, 'Continue in background');
  expect(screen.queryByRole('dialog')).toBeNull();
  await act(async () => installed());
  await waitFor(() => expect(workers.start).toHaveBeenCalledOnce());
  await waitFor(() => expect(saved()).toHaveLength(0));
  expect(workers.install).toHaveBeenCalledOnce();
  expect(localStorage.getItem('mf:worker-setups')).toBe('[]');
  expect(JSON.stringify({ ...localStorage })).not.toMatch(/239814|secret-token/);
});

it('an unfinished setup is still there after the app restarts', async () => {
  const { workers } = fakeServer();
  workers.install.mockRejectedValueOnce(nativeError);
  await start(renderWizard());
  await screen.findByRole('alert');
  vi.resetModules();
  const restarted = await import('../setups');
  expect(restarted.nextStep(restarted.findSetup(saved()[0]!.id)!)).toBe('install');
});

it('goes back to the answers when the server was wrong and nothing was done', async () => {
  const { workers } = fakeServer();
  workers.checkServer.mockRejectedValueOnce(nativeError);
  const user = renderWizard();
  await start(user, 'dev@typo');
  await screen.findByRole('alert');
  await press(user, 'Back');
  const login = screen.getByLabelText('Server');
  expect(login).toHaveValue('dev@typo');
  await user.clear(login);
  await user.type(login, 'dev@box');
  await press(user, 'Set up worker');
  expect(await screen.findByText('Build box is ready')).toBeVisible();
  expect(workers.checkServer.mock.lastCall?.[0]).toBe('dev@box');
  act(() => openWorkerSetup());
  expect(screen.queryByText('Not finished')).toBeNull();
});

it('goes on without a provider that can’t be installed', async () => {
  const { workers, accounts } = fakeServer();
  accounts.codex = { ...accounts.codex, installed: false };
  workers.installProvider.mockRejectedValueOnce({ code: 'provider-install-failed', message: 'No installer.' });
  const user = renderWizard();
  await start(user);
  expect(await screen.findByRole('alert')).toHaveTextContent('Codex: No installer.');
  await press(user, 'Continue without Codex');
  expect(await screen.findByText(/Claude Code is ready to use/)).toBeVisible();
});

it('waits for the sign-in, checks it again, and continues with what is signed in', async () => {
  const { workers, accounts } = fakeServer();
  accounts.claude = { ...accounts.claude, account: 'signed-out' };
  accounts.codex = { ...accounts.codex, account: 'signed-out' };
  const user = renderWizard();
  await start(user);
  await waitFor(() => expect(screen.getByTestId('worker-providers-claude-action')).toBeEnabled());
  expect(stepState('signin')).toBe('waiting');
  expect(screen.getByRole('button', { name: 'Continue' })).toHaveAttribute('aria-disabled', 'true');

  await user.click(screen.getByTestId('worker-providers-claude-action'));
  await screen.findByTestId('terminal');
  expect(workers.signIn).toHaveBeenCalledWith('alpha', 'claude', expect.anything(), expect.anything());
  accounts.claude = { ...accounts.claude, account: 'signed-in' };
  act(() => term.exit());
  await user.click(await screen.findByRole('button', { name: 'Continue without Codex' }));
  expect(await screen.findByText(/Claude Code is ready to use/)).toBeVisible();
});

it('goes on by itself when every provider is signed in', async () => {
  const { accounts } = fakeServer();
  accounts.codex = { ...accounts.codex, account: 'signed-out' };
  const user = renderWizard();
  await start(user);
  await waitFor(() => expect(screen.getByTestId('worker-providers-codex-action')).toBeEnabled());
  await user.click(screen.getByTestId('worker-providers-codex-action'));
  await screen.findByTestId('terminal');
  accounts.codex = { ...accounts.codex, account: 'signed-in' };
  act(() => term.exit());
  expect(await screen.findByText('Build box is ready')).toBeVisible();
});

it('Try it switches to the worker and opens a new session there with a provider that is signed in', async () => {
  fakeServer();
  const user = renderWizard();
  await start(user);
  await user.click(await screen.findByRole('button', { name: 'Try it' }));
  await waitFor(() => expect(screen.getByTestId('active-worker')).toHaveTextContent('Build box'));
  await waitFor(() => expect(session.open).toHaveBeenCalledExactlyOnceWith({ projectId: null, adapterId: 'claude' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('Try it stays open and says so when the worker is gone', async () => {
  const { host } = fakeServer();
  const user = renderWizard();
  await start(user);
  await screen.findByText('Build box is ready');
  await host.daemons.setToken('ssh:alpha', '');
  await press(user, 'Try it');
  expect(await screen.findByRole('alert')).toHaveTextContent('Pair this worker again');
  expect(session.open).not.toHaveBeenCalled();
});

it('refuses a login that is already paired', async () => {
  const { host, workers } = fakeServer();
  await host.daemons.upsert({ id: 'ssh:other', host: 'dev@box', kind: 'remote', label: 'Box' });
  await start(renderWizard());
  expect(await screen.findByRole('alert')).toHaveTextContent('already paired');
  expect(workers.checkServer).not.toHaveBeenCalled();
});

it('keeps failure, retry and sign-in in the list until the person opens the steps', async () => {
  const { workers, accounts } = fakeServer();
  accounts.codex = { ...accounts.codex, account: 'signed-out' };
  workers.install.mockRejectedValueOnce(nativeError);
  const user = renderWizard({ background: true });
  render(<UnfinishedSetups />);
  await start(user);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByRole('alert')).toHaveTextContent(nativeError.message);
  await press(user, 'Retry');
  expect(await screen.findByText(/Sign in to Codex · Step 5 of 6/)).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  await press(user, /Sign in/);
  expect(stepState('signin')).toBe('waiting');
});

it('pairs inside the server form and forgets the code when the address changes', async () => {
  const { host } = fakeServer();
  const network = fakeNetwork();
  vi.spyOn(host.app, 'getInfo').mockResolvedValue({
    version: '1',
    author: '',
    homedir: '',
    computerName: 'Alex’s Mac',
  });
  const user = renderWizard();
  const login = screen.getByLabelText('Server');
  await user.type(login, 'https://studio.example');
  await press(user, 'Check address');
  await user.type(await screen.findByLabelText('Pairing code'), 'abc123');
  await user.clear(login);
  await user.type(login, 'https://box.example');
  expect(screen.queryByLabelText('Pairing code')).toBeNull();
  await press(user, 'Check address');
  expect(await screen.findByLabelText('Pairing code')).toHaveValue('');
  await user.type(screen.getByLabelText('Pairing code'), 'def456');
  await press(user, 'Pair worker');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await host.daemons.list()).toMatchObject([{ host: 'box.example' }]);
  const sent = network.mock.calls.map(([, init]) => init?.body).filter((body) => typeof body === 'string');
  expect(sent.map((body) => JSON.parse(body))).toMatchObject([{ pairingCode: 'DEF456', deviceName: 'Alex’s Mac' }]);
});
