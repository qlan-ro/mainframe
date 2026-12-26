import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { markAuthFailure } from '@/lib/daemon/auth-failure-store';
import { mfToast } from '@/lib/toast';
import { useCloudAccount, type Account } from '@/features/cloud/account';
import { useKnownCloud, type KnownCloud } from '@/features/cloud/known';
import { ASSISTANT, usePlacement } from '@/features/projects/placement/placement-store';
import { useLayoutStore } from '@/store/layout';
import { useSettingsStore } from '@/store/settings';
import { useUnreadStore } from '@/store/unread-store';
import { OLD_TOKEN, LOCAL, FakeSocket, network, host, app, choose, click, openMenu, pick } from './account-harness';

vi.mock('@/features/cloud/account', async (original) => ({
  ...(await original<typeof import('@/features/cloud/account')>()),
  cloudConfigured: () => true,
}));

function openTerminalOn(daemonId: string) {
  useLayoutStore
    .getState()
    .addSessionTab('there', { id: `on ${daemonId}`, kind: 'terminal', title: 'Terminal', daemonId });
}
afterEach(() => useLayoutStore.setState({ ...useLayoutStore.getInitialState(), sessions: new Map() }));

describe('Settings of one worker', () => {
  it('names the worker, and moves to another and back, moving the socket and dropping the old state', async () => {
    useUnreadStore.setState({ unread: new Set(['chat-of-this-mac']) });
    useSettingsStore.setState({ selectedProvider: 'claude' });
    render(app());
    expect(await screen.findByTestId('settings-worker')).toHaveTextContent('This Mac');

    await choose('settings-worker', 'Studio Mac');
    expect(getActiveDaemon()).toEqual({
      id: 'studio',
      kind: 'remote',
      label: 'Studio Mac',
      baseUrl: 'https://studio.example.com',
      token: OLD_TOKEN,
    });
    expect(screen.getByTestId('settings-worker')).toHaveTextContent('Studio Mac');
    expect(useUnreadStore.getState().unread.size).toBe(0);
    expect(useSettingsStore.getState().selectedProvider).toBe('claude');

    // The port in context is the remote's by now; the local entry must keep its own.
    await choose('settings-worker', 'This Mac');
    expect(getActiveDaemon()).toEqual(LOCAL);
    expect(FakeSocket.opened.map(({ url, close }) => [url, close.mock.calls.length])).toEqual([
      [`wss://studio.example.com?token=${OLD_TOKEN}`, 1],
      ['ws://127.0.0.1:31415', 0],
    ]);
  });

  it('stays out of the way while this Mac is the only worker', async () => {
    for (const { id } of await host.daemons.list()) await host.daemons.remove(id);
    render(app());
    await waitFor(() => expect(screen.queryByTestId('worker-row-studio')).toBeNull());
    expect(screen.queryByTestId('settings-worker')).toBeNull();
  });
});

describe('Personal workers', () => {
  it('lists each worker by name, and leaves this Mac without a menu', async () => {
    render(app());
    expect(await screen.findByTestId('worker-row-studio')).toHaveTextContent('Studio Mac');
    expect(screen.getByTestId('worker-row-local')).toHaveTextContent('This Mac');
    expect(screen.queryByTestId('worker-row-local-menu')).toBeNull();
    await openMenu('studio');
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Rename…',
      'Pair again…',
      'Remove…',
    ]);
  });
  it('says which workers answer, and offers a new pairing where the token was refused', async () => {
    network.mockImplementation(async (url) => {
      if (url.includes('31500')) throw new TypeError('offline');
      return Response.json({ version: '1.2.3' });
    });
    render(app());
    await waitFor(() => expect(screen.getByTestId('worker-row-studio')).toHaveTextContent('Connected'));
    await waitFor(() => expect(screen.getByTestId('worker-row-qa')).toHaveTextContent('Offline'));
    act(() => markAuthFailure('studio'));
    expect(screen.getByTestId('worker-row-studio')).toHaveTextContent('Pairing expired');
    await click('worker-row-studio-pair');
    expect(await screen.findByText('https://studio.example.com')).toBeInTheDocument();
  });
  const cli = (provider: string, account: string) => ({ provider, installed: account !== 'missing', account });
  async function setupSsh(found: ReturnType<typeof cli>[]) {
    const target = 'sam@studio';
    const providers = vi.fn(async () => found);
    const list = async () => [{ workerId: 'w', target, baseUrl: LOCAL.baseUrl }];
    Object.assign(host, { personalWorkers: { list, providers, onDisconnected: async () => () => {} } });
    await host.daemons.upsert({ id: 'ssh:w', kind: 'remote', label: 'Shed', host: target });
    return providers;
  }
  it.each([
    ['Needs sign-in · Codex', [cli('claude', 'signed-in'), cli('codex', 'signed-out')]],
    ['Needs sign-in', [cli('claude', 'signed-out'), cli('codex', 'missing')]],
    ['No AI provider', [cli('claude', 'missing'), cli('codex', 'missing')]],
    ['Connected', [cli('claude', 'unknown'), cli('codex', 'missing')]],
  ])('says "%s" for the worker in use that this Mac set up, from its providers', async (word, found) => {
    const providers = await setupSsh(found);
    setActiveDaemon({ ...LOCAL, id: 'ssh:w', kind: 'remote', label: 'Shed' });
    render(app());
    await waitFor(() => expect(providers).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('worker-row-ssh:w')).toHaveTextContent(word));
  });
  it('checks a disconnected SSH worker only on request', async () => {
    const providers = await setupSsh([cli('codex', 'signed-out')]);
    const view = render(app());
    const row = await screen.findByTestId('worker-row-ssh:w');
    expect(row).toHaveTextContent('Not checked');
    expect(providers).not.toHaveBeenCalled();
    fireEvent.click(within(row).getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(row).toHaveTextContent('Needs sign-in · Codex'));
    view.unmount();
    render(app());
    expect(await screen.findByTestId('worker-row-ssh:w')).toHaveTextContent('Last answered');
  });
  it('says that a paired worker has no AI provider', async () => {
    network.mockImplementation(async (url) =>
      Response.json({ success: true, data: url.endsWith('/api/adapters') ? [{ id: 'codex', installed: false }] : [] }),
    );
    render(app());
    await waitFor(() => expect(screen.getByTestId('worker-row-studio')).toHaveTextContent('No AI provider'));
  });

  it('renames a worker and removes it', async () => {
    render(app());
    await pick('qa', 'rename');
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'Build box' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('worker-row-qa')).toHaveTextContent('Build box'));
    usePlacement.setState({ defaultWorker: 'qa' });
    await pick('qa', 'remove');
    await choose('remove-worker-replacement', 'Studio Mac');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Remove/ }));
    });
    await waitFor(() => expect(screen.queryByTestId('worker-row-qa')).toBeNull());
    expect((await host.daemons.list()).map((d) => d.id)).toEqual(['studio', 'lan']);
    expect(usePlacement.getState().defaultWorker).toBe('studio');
  });

  it('says that a removal closes terminals only when that worker’s sessions have some', async () => {
    const warning = 'Terminals open in its sessions are closed, and what runs in them stops.';
    openTerminalOn('studio');
    render(app());
    await pick('qa', 'remove');
    expect(await screen.findByTestId('daemon-dialog-remove')).not.toHaveTextContent('Terminals');
    await click('daemon-dialog-cancel');
    await pick('studio', 'remove');
    expect(await screen.findByTestId('daemon-dialog-remove')).toHaveTextContent(warning);
  });

  it('says when a rename or a removal could not be saved, and keeps the worker as it was', async () => {
    const said = vi.spyOn(mfToast, 'error');
    vi.spyOn(host.daemons, 'upsert').mockRejectedValue('write remote-daemons.json: No space left on device');
    vi.spyOn(host.daemons, 'remove').mockRejectedValue('write remote-daemons.json: No space left on device');
    render(app());
    await pick('qa', 'rename');
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'Build box' } });
    await click('daemon-dialog-confirm');
    await pick('qa', 'remove');
    await click('daemon-dialog-confirm');
    const description = 'Check this computer’s free disk space and try again.';
    await waitFor(() =>
      expect(said.mock.calls).toEqual([
        ['Couldn’t rename QA daemon', { description }],
        ['Couldn’t remove QA daemon', { description }],
      ]),
    );
    expect(screen.getByTestId('worker-row-qa')).toHaveTextContent('QA daemon');
    said.mockRestore();
  });
});

it('marks the avatar while the worker in use needs attention, and leaves the app usable when a remote one is lost', async () => {
  setActiveDaemon({ ...LOCAL, id: 'new', kind: 'remote', label: 'New Mac' });
  const { rerender } = render(app());
  const state = () => screen.getByTestId('sidebar-account').querySelector('[aria-label]')?.getAttribute('aria-label');
  await waitFor(() => expect(state()).toBe('Connected'));
  act(() => markAuthFailure('new'));
  expect(screen.getByTestId('account-attention')).toHaveTextContent('Pair New Mac again');
  vi.useFakeTimers();
  try {
    rerender(app('disconnected'));
    expect(screen.queryByText('New Mac is offline')).toBeNull();
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.getByTestId('account-attention')).toHaveTextContent('New Mac is offline');
  } finally {
    vi.useRealTimers();
  }
  expect(screen.queryByTestId('daemon-unreachable')).toBeNull();
});

describe('Mainframe Cloud', () => {
  const signIn = () => {
    const transport = vi.fn<CloudTransport>(async () => ({ status: 200, body: { data: null } }));
    const profile = { id: 'u1', name: 'Sam' };
    useCloudAccount.setState({ account: { profile, transport } as unknown as Account });
    return transport;
  };
  afterEach(() => useKnownCloud.setState({ known: null }));

  const page = () => (
    <>
      {app()}
      <ConfirmDialogHost />
    </>
  );
  const terminalWorkers = () =>
    useLayoutStore
      .getState()
      .sessions.get('there')
      ?.run?.panes.flatMap((pane) => pane.tabs.map((tab) => tab.daemonId));

  it('shows who is signed in, and signs out here at once when no terminal closes with it', async () => {
    signIn();
    openTerminalOn('studio');
    render(page());
    expect(await screen.findByText('Sam')).toBeInTheDocument();
    await click('cloud-sign-out');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(screen.queryByText('Sam')).toBeNull());
    expect(screen.getByTestId('cloud-sign-in')).toHaveTextContent('Sign in…');
    expect(terminalWorkers()).toEqual(['studio']);
  });

  it('asks before a sign-out that closes terminals of project workers, and changes nothing on Cancel', async () => {
    const transport = signIn();
    openTerminalOn('studio');
    openTerminalOn('workspace:aB01');
    render(page());
    await click('cloud-sign-out');
    expect(screen.getByRole('alertdialog', { name: 'Sign out?' })).toHaveTextContent(
      'Terminals open in sessions on project workers are closed, and what runs in them stops.',
    );
    await click('cloud-sign-out-confirm-cancel');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(transport).not.toHaveBeenCalled();
    expect(screen.getByText('Sam')).toBeInTheDocument();
    expect(terminalWorkers()).toEqual(['studio', 'workspace:aB01']);

    await click('cloud-sign-out');
    await click('cloud-sign-out-confirm-confirm');
    await waitFor(() => expect(screen.queryByText('Sam')).toBeNull());
    expect(terminalWorkers()).toEqual(['studio']);
  });

  it.each([
    ['workspace:aB01', true],
    ['studio', false],
  ])('says whether signing out everywhere closes a terminal on %s', async (daemonId, closes) => {
    signIn();
    openTerminalOn(daemonId);
    render(app());
    fireEvent.keyDown(await screen.findByTestId('cloud-menu'), { key: 'Enter' });
    await click('cloud-sign-out-everywhere');
    const text = screen.getByRole('alertdialog').textContent;
    const warning = 'Terminals open in sessions on project workers are closed, and what runs in them stops.';
    expect(text?.includes(warning)).toBe(closes);
  });

  it('asks before signing out everywhere', async () => {
    const transport = signIn();
    render(app());
    fireEvent.keyDown(await screen.findByTestId('cloud-menu'), { key: 'Enter' });
    await click('cloud-sign-out-everywhere');
    expect(transport).not.toHaveBeenCalled();
    await click('cloud-sign-out-everywhere-confirm');
    await waitFor(() => expect(screen.getByTestId('cloud-sign-in')).toBeInTheDocument());
  });

  it('offers a new sign-in, by name, once the session has ended', async () => {
    useKnownCloud.setState({ known: { profile: { id: 'u1', name: 'Sam' } } as KnownCloud });
    render(app());
    expect(await screen.findByText(/^Sam · Your sign-in ended\./)).toBeInTheDocument();
    expect(screen.getByTestId('cloud-sign-in')).toHaveTextContent('Sign in again…');
    expect(screen.getByTestId('cloud-sign-out')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-account')).toHaveAccessibleName(/Sign in again/);
  });
});

describe('Private bots', () => {
  it('starts new ones on the chosen worker, which the assistant follows until it has its own', async () => {
    usePlacement.setState({ pins: {}, opened: {}, assistantWorker: undefined, defaultWorker: undefined });
    render(app());
    await screen.findByTestId('worker-row-studio');
    await choose('placement-default-worker', 'Studio Mac');
    expect(screen.getByTestId('placement-assistant-worker')).toHaveTextContent('Default · Studio Mac');
    await choose('placement-assistant-worker', 'QA daemon');
    expect(usePlacement.getState()).toMatchObject({ defaultWorker: 'studio', assistantWorker: 'qa' });
  });

  it('holds the assistant where its conversation started', async () => {
    usePlacement.setState({ pins: { [ASSISTANT]: { workerId: 'studio', projectId: 'p', chatId: 'c' } } });
    render(app());
    await screen.findByTestId('worker-row-studio');
    expect(screen.queryByTestId('placement-assistant-worker')).toBeNull();
    expect(screen.getByText('Your chat started on Studio Mac and stays there.')).toBeInTheDocument();
  });
});

it('opens pairing for another worker from the account menu without switching', async () => {
  render(app());
  await screen.findByTestId('worker-row-studio');
  act(() => markAuthFailure('studio'));
  expect(screen.getByTestId('account-attention')).toHaveTextContent('Pair Studio Mac again');
  await click('sidebar-account');
  await click('account-worker-studio');
  expect(await screen.findByText('https://studio.example.com')).toBeVisible();
  expect(getActiveDaemon().id).toBe('local');
});

it('asks for pairing when a healthy worker rejects the provider request', async () => {
  network.mockImplementation(async (url) =>
    url.includes('studio.example.com') && !url.endsWith('/health')
      ? new Response(null, { status: 401 })
      : Response.json({ version: '1.2.3' }),
  );
  render(app());
  await waitFor(() => expect(screen.getByTestId('worker-row-studio')).toHaveTextContent('Pairing expired'));
  expect(screen.getByTestId('account-attention')).toHaveTextContent('Pair Studio Mac again');
});
