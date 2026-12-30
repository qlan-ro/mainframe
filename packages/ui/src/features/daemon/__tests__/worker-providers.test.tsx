import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { DaemonMeta, TerminalHandlers, WorkerProviderStatus } from '@qlan-ro/mainframe-types';
import { setHostForTesting, resetHostForTesting, type HostBridge } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { WorkerProvidersDialog } from '../WorkerProvidersDialog';

const terminal = vi.hoisted(() => ({ onExit: undefined as undefined | (() => void), killed: vi.fn() }));
vi.mock('@/features/terminal/TerminalInstance', () => ({
  TerminalInstance: ({ terminalId }: { terminalId: string }) => <div data-testid={`xterm-${terminalId}`} />,
}));
vi.mock('@/features/terminal/create-terminal', () => ({
  attachTerminal: async (open: (id: string, handlers: TerminalHandlers) => Promise<unknown>, onExit: () => void) => {
    terminal.onExit = onExit;
    await open('term-signin', { onData: () => {}, onExit: () => {} });
    return 'term-signin';
  },
}));
vi.mock('@/features/terminal/terminal-cache-lifecycle', () => ({ disposeCachedTerminal: terminal.killed }));

const studio: DaemonMeta = { id: 'ssh:alpha', host: 'dev@studio', kind: 'remote', label: 'Studio' };
const claudeMissing: WorkerProviderStatus = { provider: 'claude', installed: false, version: null, account: 'unknown' };
const codexSignedOut: WorkerProviderStatus = {
  provider: 'codex',
  installed: true,
  version: '0.177.3',
  account: 'signed-out',
};

function fixture(statuses: WorkerProviderStatus[], worker = studio) {
  const workers = {
    checkServer: vi.fn(),
    install: vi.fn(),
    start: vi.fn(),
    startWorkspace: vi.fn(),
    list: async () => [{ workerId: 'alpha', label: 'Studio', target: 'dev@studio', baseUrl: null }],
    reconnect: vi.fn(),
    disconnect: vi.fn(),
    onDisconnected: vi.fn(),
    providers: vi.fn(async () => statuses),
    installProvider: vi.fn(async (): Promise<WorkerProviderStatus> => ({
      ...claudeMissing,
      installed: true,
      version: '2.1.346',
      account: 'signed-out',
    })),
    signIn: vi.fn(async () => ({ write: vi.fn(), resize: vi.fn(), kill: vi.fn() })),
  } satisfies NonNullable<HostBridge['personalWorkers']>;
  setHostForTesting(Object.assign(new FakeHostBridge(), { personalWorkers: workers }));
  const close = vi.fn();
  render(<WorkerProvidersDialog worker={worker} close={close} />);
  return { workers, close };
}
const status = (provider: string) => screen.getByTestId(`worker-providers-${provider}-status`);
const action = (provider: string) => screen.getByTestId(`worker-providers-${provider}-action`);

afterEach(() => {
  cleanup();
  resetHostForTesting();
  terminal.killed.mockClear();
});

it('installs a missing provider on the stored worker only when asked', async () => {
  const { workers } = fixture([claudeMissing, codexSignedOut]);
  await waitFor(() => expect(status('claude')).toHaveTextContent('Not installed'));
  expect(status('codex')).toHaveTextContent('Needs sign-in · 0.177.3');
  expect(workers.installProvider).not.toHaveBeenCalled();

  fireEvent.click(action('claude'));

  await waitFor(() => expect(status('claude')).toHaveTextContent('Needs sign-in · 2.1.346'));
  expect(workers.installProvider).toHaveBeenCalledExactlyOnceWith('alpha', 'claude');
  expect(action('claude')).toHaveTextContent('Sign in');
});

it('sees by itself that the sign-in in the terminal worked', async () => {
  const { workers, close } = fixture([codexSignedOut, claudeMissing]);
  await waitFor(() => expect(action('codex')).toHaveTextContent('Sign in'));
  expect(screen.getByTestId('worker-providers-done')).toHaveTextContent('Done');
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();

  fireEvent.click(action('codex'));

  const panel = await screen.findByTestId('worker-providers-sign-in');
  expect(await within(panel).findByTestId('xterm-term-signin')).toBeInTheDocument();
  expect(workers.signIn).toHaveBeenCalledWith(
    'alpha',
    'codex',
    expect.objectContaining({ id: 'term-signin' }),
    expect.anything(),
  );
  workers.providers.mockResolvedValue([{ ...codexSignedOut, account: 'signed-in' }, claudeMissing]);
  terminal.onExit?.();

  await waitFor(() => expect(status('codex')).toHaveTextContent('Ready · 0.177.3'));
  expect(terminal.killed).toHaveBeenCalledWith('term-signin');
  expect(screen.queryByTestId('worker-providers-sign-in')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(close).toHaveBeenCalled();
});

it('keeps the terminal and its text when the sign-in ended without an account', async () => {
  const { workers } = fixture([codexSignedOut]);
  await waitFor(() => expect(action('codex')).toBeEnabled());
  fireEvent.click(action('codex'));
  await screen.findByTestId('xterm-term-signin');
  expect(action('codex')).toHaveAttribute('aria-disabled', 'true');
  terminal.onExit?.();
  await waitFor(() => expect(workers.providers).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(action('codex')).not.toHaveAttribute('aria-disabled'));
  expect(status('codex')).toHaveTextContent('Needs sign-in');
  expect(screen.getByTestId('xterm-term-signin')).toBeInTheDocument();
  expect(terminal.killed).not.toHaveBeenCalled();
});

it('offers Check again only after a check failed', async () => {
  const { workers } = fixture([codexSignedOut]);
  await waitFor(() => expect(action('codex')).toBeEnabled());
  fireEvent.click(action('codex'));
  await screen.findByTestId('xterm-term-signin');
  workers.providers.mockRejectedValueOnce(new Error('offline'));
  terminal.onExit?.();
  const again = await screen.findByRole('button', { name: 'Check again' });
  workers.providers.mockResolvedValue([{ ...codexSignedOut, account: 'signed-in' }]);
  await waitFor(() => expect(again).toBeEnabled());
  fireEvent.click(again);
  await waitFor(() => expect(status('codex')).toHaveTextContent('Ready'));
  expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();
  expect(screen.queryByTestId('worker-providers-sign-in')).toBeNull();
});

it.each([
  { name: 'a different login', worker: { ...studio, host: 'dev@elsewhere' } },
  { name: 'a non-SSH worker', worker: { ...studio, id: 'remote-alpha' } },
])('refuses to act on $name', async ({ worker }) => {
  const { workers } = fixture([claudeMissing], worker);
  await screen.findByRole('alert');
  expect(workers.providers).not.toHaveBeenCalled();
});

it.each([
  {
    name: 'fixed native message',
    error: { code: 'key-login-failed', message: 'SSH key login failed.' },
    shown: 'SSH key login failed.',
  },
  {
    name: 'unexpected process text',
    error: new Error('stderr: token=abc'),
    shown: 'Couldn’t check the providers on this worker.',
  },
])('shows only a $name', async ({ error, shown }) => {
  const { workers } = fixture([codexSignedOut]);
  await waitFor(() => expect(action('codex')).toBeEnabled());
  workers.providers.mockRejectedValue(error);
  fireEvent.click(action('codex'));
  fireEvent.click(await screen.findByRole('button', { name: 'Close terminal' }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(shown));
  expect(screen.getByRole('alert')).not.toHaveTextContent('token=abc');
});
