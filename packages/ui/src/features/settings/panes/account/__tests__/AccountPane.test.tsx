/** The account page on the real registry, active-daemon singleton and socket client. Only the network and the host are fakes. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { DaemonMeta, DaemonTarget } from '@qlan-ro/mainframe-types';
import { ConnectionStatusProvider } from '@/app/ConnectionStatusContext';
import type { ConnectionState } from '@/app/useConnectionState';
import { SidebarProvider } from '@/components/ui/sidebar';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import {
  clearAuthFailure,
  hasAuthFailure,
  markAuthFailure,
  subscribeAuthFailures,
} from '@/lib/daemon/auth-failure-store';
import { daemonWs } from '@/lib/daemon/ws-client';
import { setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { useCloudAccount, type Account } from '@/features/cloud/account';
import { useKnownCloud, type KnownCloud } from '@/features/cloud/known';
import { ASSISTANT, usePlacement } from '@/features/projects/placement/placement-store';
import { useUnreadStore } from '@/store/unread-store';
import { AccountButton } from '@/features/daemon/AccountButton';
import { ActiveDaemonProvider, useActiveDaemon } from '@/features/daemon/active-daemon-context';
import { daemonOrigin } from '@/features/daemon/pair-daemon';
import { WorkerHost } from '@/features/daemon/WorkerHost';
import { AccountPane } from '../AccountPane';

const OLD_TOKEN = 'old-token';
const NEW_TOKEN = 'new-token';
const LOCAL: DaemonTarget = {
  id: 'local',
  kind: 'local',
  label: 'This Mac',
  baseUrl: 'http://127.0.0.1:31415',
  token: null,
};
// No scheme: an entry saved before the scheme was recorded.
const STUDIO: DaemonMeta = { id: 'studio', kind: 'remote', label: 'Studio Mac', host: 'studio.example.com' };
const QA: DaemonMeta = { id: 'qa', kind: 'remote', label: 'QA daemon', host: '127.0.0.1:31500', scheme: 'http' };
const LAN: DaemonMeta = { id: 'lan', kind: 'remote', label: 'LAN box', host: '192.168.1.10:31415', scheme: 'http' };
const REMOTES = [STUDIO, QA, LAN];

class FakeSocket {
  static opened: FakeSocket[] = [];
  readyState = 1;
  close = vi.fn();
  constructor(readonly url: string) {
    FakeSocket.opened.push(this);
  }
}
const network = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
vi.stubGlobal('WebSocket', FakeSocket);
vi.stubGlobal('fetch', network);
// input-otp polls this from a timer and jsdom lacks it.
document.elementFromPoint ??= () => null;

let host: FakeHostBridge;

beforeEach(async () => {
  daemonWs.disconnect();
  FakeSocket.opened = [];
  localStorage.clear();
  host = new FakeHostBridge();
  setHostForTesting(host);
  for (const remote of REMOTES) {
    await host.daemons.upsert(remote);
    await host.daemons.setToken(remote.id, OLD_TOKEN);
    clearAuthFailure(remote.id);
  }
  setActiveDaemon(LOCAL);
  network
    .mockReset()
    .mockImplementation(async (url) =>
      Response.json(
        url.endsWith('/health') ? { version: '1.2.3' } : { success: true, data: { token: NEW_TOKEN, deviceId: 'd1' } },
      ),
    );
});

/** As App.tsx: the port follows the active daemon and a switch remounts the shell. */
function Shell({ connection }: { connection: ConnectionState }) {
  const { target } = useActiveDaemon();
  return (
    <DaemonPortProvider port={Number(new URL(target.baseUrl).port) || 443}>
      <ConnectionStatusProvider value={{ state: connection, daemonStatus: 'ok' }}>
        <SidebarProvider key={target.id}>
          <WorkerHost />
          <AccountButton selected={false} />
          <AccountPane />
        </SidebarProvider>
      </ConnectionStatusProvider>
    </DaemonPortProvider>
  );
}
const app = (connection: ConnectionState = 'connected') => (
  <ActiveDaemonProvider>
    <Shell connection={connection} />
  </ActiveDaemonProvider>
);

/** Clicks, then lets the fake host and network answer. */
const click = async (testId: string) => {
  const element = await screen.findByTestId(testId);
  await act(async () => {
    fireEvent.click(element);
  });
};
const type = async (testId: string, value: string) =>
  fireEvent.change(await screen.findByTestId(testId), { target: { value } });
const openMenu = async (id: string) =>
  fireEvent.keyDown(await screen.findByTestId(`worker-row-${id}-menu`), { key: 'Enter' });
const pick = async (id: string, action: string) => {
  await openMenu(id);
  await click(`worker-row-${id}-${action}`);
};

/** Renders with `remote` active and its token refused by the daemon. */
function renderRevoked(remote: DaemonMeta) {
  const { id, kind, label } = remote;
  setActiveDaemon({ id, kind, label, baseUrl: daemonOrigin(remote), token: OLD_TOKEN });
  daemonWs.setPort(443);
  daemonWs.connect();
  markAuthFailure(id);
  return render(app());
}

async function verifyUrl(url: string) {
  await click('worker-add');
  await type('daemon-add-url', url);
  await click('daemon-add-verify');
}

const openRepair = (id: string) => pick(id, 'repair');

async function submitCode() {
  await type('daemon-pair-code', 'abc123');
  await click('daemon-add-confirm');
}

const PAIRING_BODY = { pairingCode: 'ABC123', deviceName: 'This Mac', clientDeviceId: expect.any(String) };
const lastRequest = () => {
  // The page also asks each address whether it answers; pairing is the call with a body.
  const [url, init] = network.mock.calls.filter(([, init]) => init.body).pop()!;
  return { url, body: JSON.parse(init.body as string) as unknown };
};

describe('Personal workers', () => {
  it('shows another worker’s sessions and goes back, moving the socket and dropping the old state', async () => {
    useUnreadStore.setState({ unread: new Set(['chat-of-this-mac']) });
    render(app());
    expect(await screen.findByTestId('worker-row-studio')).toHaveTextContent('studio.example.com');
    expect(screen.getByTestId('worker-row-local')).toHaveTextContent('127.0.0.1:31415');

    await pick('studio', 'show');
    expect(getActiveDaemon()).toEqual({
      id: 'studio',
      kind: 'remote',
      label: 'Studio Mac',
      baseUrl: 'https://studio.example.com',
      token: OLD_TOKEN,
    });
    expect(useUnreadStore.getState().unread.size).toBe(0);
    await openMenu('studio');
    expect(screen.queryByTestId('worker-row-studio-show')).toBeNull();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    // The port in context is the remote's by now; the local entry must keep its own.
    await pick('local', 'show');
    expect(getActiveDaemon()).toEqual(LOCAL);
    expect(FakeSocket.opened.map(({ url, close }) => [url, close.mock.calls.length])).toEqual([
      [`wss://studio.example.com?token=${OLD_TOKEN}`, 1],
      ['ws://127.0.0.1:31415', 0],
    ]);
  });

  it('says which workers answer, and offers a new pairing where the token was refused', async () => {
    network.mockImplementation(async (url) => {
      if (url.includes('31500')) throw new TypeError('offline');
      return Response.json({ version: '1.2.3' });
    });
    render(app());
    await waitFor(() => expect(screen.getByTestId('worker-row-studio')).toHaveTextContent('Ready'));
    await waitFor(() => expect(screen.getByTestId('worker-row-qa')).toHaveTextContent('Offline'));
    act(() => markAuthFailure('studio'));
    expect(screen.getByTestId('worker-row-studio')).toHaveTextContent('Pairing expired');
    await click('worker-row-studio-pair');
    expect(await screen.findByText('https://studio.example.com')).toBeInTheDocument();
  });

  it('renames a worker and removes it', async () => {
    render(app());
    await pick('qa', 'rename');
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'Build box' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('worker-row-qa')).toHaveTextContent('Build box'));
    await pick('qa', 'remove');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Remove/ }));
    });
    await waitFor(() => expect(screen.queryByTestId('worker-row-qa')).toBeNull());
    expect((await host.daemons.list()).map((d) => d.id)).toEqual(['studio', 'lan']);
  });
});

it('marks the avatar while the worker in use needs attention, and covers the app when a remote one is lost', async () => {
  // Active, but not listed by the registry.
  setActiveDaemon({ ...LOCAL, id: 'new', kind: 'remote', label: 'New Mac' });
  const { rerender } = render(app());
  const state = () => screen.getByTestId('sidebar-account').querySelector('[aria-label]')?.getAttribute('aria-label');
  await waitFor(() => expect(state()).toBe('Connected'));
  act(() => markAuthFailure('new'));
  expect(state()).toBe('Re-pair needed');
  expect(screen.queryByTestId('daemon-unreachable-switchlocal')).toBeNull();
  rerender(app('disconnected'));
  expect(state()).toBe('Unreachable');
  await click('daemon-unreachable-switchlocal');
  expect(getActiveDaemon()).toEqual(LOCAL);
});

describe('Mainframe Cloud', () => {
  const signIn = () => {
    const transport = vi.fn<CloudTransport>(async () => ({ status: 200, body: { data: null } }));
    const profile = { id: 'u1', name: 'Sam' };
    useCloudAccount.setState({ account: { profile, transport } as unknown as Account });
    return transport;
  };
  afterEach(() => useKnownCloud.setState({ known: null }));

  it('shows who is signed in, and signs out here', async () => {
    signIn();
    render(app());
    expect(await screen.findByText('Sam')).toBeInTheDocument();
    await click('cloud-sign-out');
    await waitFor(() => expect(screen.queryByText('Sam')).toBeNull());
    expect(screen.getByTestId('cloud-sign-in')).toHaveTextContent('Sign in…');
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
    expect(await screen.findByText('Sam')).toBeInTheDocument();
    expect(screen.getByTestId('cloud-sign-in')).toHaveTextContent('Sign in again…');
    expect(screen.getByTestId('cloud-sign-out')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar-account')).toHaveAccessibleName(/Signed out/);
  });
});

describe('Private bots', () => {
  it('starts new ones on the chosen worker, which the assistant follows until it has its own', async () => {
    usePlacement.setState({ pins: {}, opened: {}, assistantWorker: undefined, defaultWorker: undefined });
    render(app());
    const choose = async (select: string, option: string) => {
      fireEvent.keyDown(await screen.findByTestId(select), { key: 'Enter' });
      fireEvent.click(await screen.findByRole('option', { name: option }));
    };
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
    expect(screen.getByTestId('placement-assistant-worker')).toBeDisabled();
    expect(screen.getByText('Stays on Studio Mac after its first message')).toBeInTheDocument();
  });
});

describe('pairing a new daemon', () => {
  it.each([
    ['https://tunnel.example.com/', 'https', 'tunnel.example.com'],
    // The webview CSP admits 127.0.0.1 only.
    ['http://localhost:31500', 'http', '127.0.0.1:31500'],
    // Rewriting this one would break TLS hostname verification.
    ['https://localhost:8443', 'https', 'localhost:8443'],
  ] as const)('%s is stored as %s %s and opened once the dialog has closed', async (typed, scheme, address) => {
    render(app());
    await verifyUrl(typed);
    expect(await screen.findByTestId('daemon-add-reachable')).toHaveTextContent('Daemon reachable — v1.2.3');
    await click('daemon-add-continue');
    await submitCode();

    // A switch remounts the shell, so an early one would take this confirmation away.
    expect(await screen.findByText('Paired')).toBeInTheDocument();
    expect(getActiveDaemon()).toEqual(LOCAL);
    expect(lastRequest()).toEqual({ url: `${new URL(typed).origin}/api/auth/confirm`, body: PAIRING_BODY });

    const baseUrl = `${scheme}://${address}`;
    await waitFor(() => expect(getActiveDaemon()).toMatchObject({ baseUrl, token: NEW_TOKEN }), { timeout: 3000 });
    const { id, label } = getActiveDaemon();
    if (scheme === 'http') expect(label).toBe(address);
    expect(await host.daemons.list()).toContainEqual(expect.objectContaining({ id, host: address, scheme }));
    expect(await host.daemons.getToken(id)).toBe(NEW_TOKEN);
  });

  it('tells a refused URL from an unreachable one, and retries only the latter', async () => {
    render(app());
    await verifyUrl('http://192.168.1.10:31415');
    expect(await screen.findByTestId('daemon-add-insecure')).toBeInTheDocument();
    for (const absent of ['daemon-add-unreachable', 'daemon-add-retry', 'daemon-add-continue']) {
      expect(screen.queryByTestId(absent), absent).toBeNull();
    }

    await type('daemon-add-url', 'https://tunnel.example.com');
    network.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(Response.json({}));
    fireEvent.keyDown(screen.getByTestId('daemon-add-url'), { key: 'Enter' });
    expect(await screen.findByTestId('daemon-add-unreachable')).toHaveTextContent("Couldn't reach this URL");
    await click('daemon-add-retry');
    expect(await screen.findByText('Daemon reachable')).toBeInTheDocument();
  });

  it('does not claim success when the token cannot be stored', async () => {
    vi.spyOn(host.daemons, 'setToken').mockRejectedValue(new Error('keychain write failed'));
    render(app());
    await verifyUrl('https://tunnel.example.com');
    await click('daemon-add-continue');
    await submitCode();

    expect(await screen.findByTestId('daemon-add-storage-error')).toBeInTheDocument();
    expect(screen.queryByText('Paired')).toBeNull();
  });
});

describe('re-pairing the active daemon', () => {
  it.each([
    { daemon: STUDIO, origin: 'https://studio.example.com' },
    { daemon: QA, origin: 'http://127.0.0.1:31500' },
  ])('swaps the token of $daemon.label at $origin without ending the session', async ({ daemon, origin }) => {
    renderRevoked(daemon);
    const tokenWhenCleared: (string | null)[] = [];
    const stop = subscribeAuthFailures(() => tokenWhenCleared.push(getActiveDaemon().token));
    await openRepair(daemon.id);
    expect(await screen.findByText(origin)).toBeInTheDocument();
    expect(screen.queryByTestId('daemon-add-url')).toBeNull();
    await submitCode();

    expect(await screen.findByText(`Paired with ${daemon.label}`)).toBeInTheDocument();
    expect(lastRequest()).toEqual({ url: `${origin}/api/auth/confirm`, body: PAIRING_BODY });
    expect(await host.daemons.getToken(daemon.id)).toBe(NEW_TOKEN);
    expect(tokenWhenCleared).toEqual([NEW_TOKEN]);
    expect(await host.daemons.list()).toEqual(REMOTES);
    expect(FakeSocket.opened).toHaveLength(1);
    expect(FakeSocket.opened[0]!.close).not.toHaveBeenCalled();
    stop();
  });

  const offline = () => network.mockRejectedValueOnce(new TypeError('offline'));
  const rejected = () => network.mockResolvedValueOnce(Response.json({ success: false }, { status: 401 }));
  const lostToken = () => vi.spyOn(host.daemons, 'getToken').mockResolvedValue(null);
  it.each([
    ['the code is rejected', STUDIO, rejected, "That code didn't work", OLD_TOKEN],
    ['the network fails', STUDIO, offline, 'Re-pair', OLD_TOKEN],
    ['the host is refused', LAN, () => {}, /^Plain http works only on this machine/, OLD_TOKEN],
    ['the keyring returns no token', STUDIO, lostToken, 'Paired with Studio Mac', null],
  ])('keeps the live token and the marker when %s', async (_when, daemon, arrange, shows, stored) => {
    renderRevoked(daemon);
    await openRepair(daemon.id);
    arrange();
    await submitCode();

    expect(await screen.findByText(shows)).toBeInTheDocument();
    expect(await host.daemons.getToken(daemon.id)).toBe(stored);
    expect(getActiveDaemon().token).toBe(OLD_TOKEN);
    expect(hasAuthFailure(daemon.id)).toBe(true);
  });
});
