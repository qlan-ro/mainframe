/** The switcher on the real registry, active-daemon singleton and socket client. Only the network and the host are fakes. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import { useUnreadStore } from '@/store/unread-store';
import { ActiveDaemonProvider, useActiveDaemon } from '../active-daemon-context';
import { closeWorkerSetup } from '../../worker-setup/view';
import { WorkerSetupHost } from '../../worker-setup/WorkerSetupHost';
import { DaemonSwitcher } from '../DaemonSwitcher';
import { daemonOrigin } from '../pair-daemon';

vi.mock('@/features/sessions/new-thread/use-open-new-thread-draft', () => ({ useOpenNewThreadDraft: () => vi.fn() }));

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
  closeWorkerSetup();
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
          <DaemonSwitcher />
          <WorkerSetupHost />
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
const openMenu = () => fireEvent.keyDown(screen.getByTestId('shell-rail-daemon'), { key: 'Enter' });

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
  openMenu();
  await click('daemon-picker-add');
  await type('daemon-add-url', url);
  await click('daemon-add-verify');
}

async function openRepair(id: string) {
  openMenu();
  await click(`daemon-row-${id}-manage`);
  await click(`daemon-row-${id}-repair`);
}

async function submitCode() {
  await type('daemon-pair-code', 'abc123');
  await click('daemon-add-confirm');
}

const PAIRING_BODY = { pairingCode: 'ABC123', deviceName: 'This Mac', clientDeviceId: expect.any(String) };
const lastRequest = () => {
  const [url, init] = network.mock.lastCall!;
  return { url, body: JSON.parse(init.body as string) as unknown };
};

describe('DaemonSwitcher', () => {
  it('switches to a remote and back, moving the socket and dropping the old state', async () => {
    useUnreadStore.setState({ unread: new Set(['chat-of-this-mac']) });
    render(app());
    openMenu();
    expect(await screen.findByTestId('daemon-row-studio')).toHaveTextContent('Studio Macstudio.example.com');
    expect(screen.getByTestId('daemon-row-local')).toHaveTextContent('This MacLocal127.0.0.1:31415');

    await click('daemon-row-studio');
    expect(screen.getByTestId('shell-rail-daemon')).toHaveTextContent('Studio Mac');
    expect(getActiveDaemon()).toEqual({
      id: 'studio',
      kind: 'remote',
      label: 'Studio Mac',
      baseUrl: 'https://studio.example.com',
      token: OLD_TOKEN,
    });
    expect(useUnreadStore.getState().unread.size).toBe(0);

    // Picking the daemon already in use must not end its session.
    openMenu();
    await click('daemon-row-studio');
    // The port in context is the remote's by now; the local entry must keep its own.
    openMenu();
    await click('daemon-row-local');
    expect(getActiveDaemon()).toEqual(LOCAL);
    expect(FakeSocket.opened.map(({ url, close }) => [url, close.mock.calls.length])).toEqual([
      [`wss://studio.example.com?token=${OLD_TOKEN}`, 1],
      ['ws://127.0.0.1:31415', 0],
    ]);
  });

  it('shows which daemon needs a re-pair, live, unless the active one is out of reach', async () => {
    // Active, but not listed by the registry.
    setActiveDaemon({ ...LOCAL, id: 'new', kind: 'remote', label: 'New Mac' });
    const { rerender } = render(app());
    expect(screen.getByTestId('shell-rail-daemon')).toHaveTextContent('New Mac');
    openMenu();
    const dot = (testId: string) =>
      screen.getByTestId(testId).querySelector('[aria-label]')?.getAttribute('aria-label');
    const dots = () => [dot('shell-rail-daemon'), dot('daemon-row-qa-dot')];
    await waitFor(() => expect(dots()).toEqual(['Connected', 'Connected']));

    act(() => markAuthFailure('qa'));
    expect(dots()).toEqual(['Connected', 'Re-pair needed']);
    act(() => markAuthFailure('new'));
    expect(dots()).toEqual(['Re-pair needed', 'Re-pair needed']);

    rerender(app('disconnected'));
    expect(dots()).toEqual(['Unreachable', 'Re-pair needed']);
    rerender(app('connecting'));
    expect(dots()).toEqual(['Re-pair needed', 'Re-pair needed']);
    act(() => clearAuthFailure('new'));
    expect(dots()).toEqual(['Connecting…', 'Re-pair needed']);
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
