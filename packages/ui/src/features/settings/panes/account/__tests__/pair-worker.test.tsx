/** Pairing a worker by address from the account page, and pairing one again. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, waitForElementToBeRemoved } from '@testing-library/react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { hasAuthFailure, markAuthFailure, subscribeAuthFailures } from '@/lib/daemon/auth-failure-store';
import { daemonWs } from '@/lib/daemon/ws-client';
import { daemonOrigin } from '@/features/daemon/pair-daemon';
import {
  OLD_TOKEN,
  NEW_TOKEN,
  LOCAL,
  STUDIO,
  QA,
  LAN,
  REMOTES,
  FakeSocket,
  network,
  host,
  app,
  click,
  type,
  pick,
} from './account-harness';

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

describe('pairing a new daemon', () => {
  it.each([
    ['https://tunnel.example.com/', 'https', 'tunnel.example.com'],
    // The webview CSP admits 127.0.0.1 only.
    ['http://localhost:31600', 'http', '127.0.0.1:31600'],
    // Rewriting this one would break TLS hostname verification.
    ['https://localhost:8443', 'https', 'localhost:8443'],
  ] as const)('%s is stored as %s %s, and the window stays on the worker it was on', async (typed, scheme, address) => {
    render(app());
    await verifyUrl(typed);
    expect(await screen.findByTestId('daemon-add-reachable')).toHaveTextContent(
      'The server answered. It runs Mainframe 1.2.3.',
    );
    await click('daemon-add-continue');
    await submitCode();

    expect(await screen.findByText('Paired')).toBeInTheDocument();
    expect(lastRequest()).toEqual({ url: `${new URL(typed).origin}/api/auth/confirm`, body: PAIRING_BODY });

    await waitForElementToBeRemoved(() => screen.queryByText('Paired'), { timeout: 3000 });
    const added = (await host.daemons.list()).find((d) => !REMOTES.includes(d))!;
    expect(added).toMatchObject({ host: address, scheme, ...(scheme === 'http' && { label: address }) });
    expect(await host.daemons.getToken(added.id)).toBe(NEW_TOKEN);
    expect(getActiveDaemon()).toEqual(LOCAL);
  });

  it.each([
    ['its name', 'Shed', 'Shed'],
    ['its address once, without a name', ' ', '127.0.0.1:31600'],
  ])('lists the new worker by %s', async (_, name, row) => {
    render(app());
    await verifyUrl('http://127.0.0.1:31600');
    await click('daemon-add-continue');
    await type('daemon-add-name', name);
    await submitCode();
    await waitFor(() =>
      expect(screen.getAllByTestId(/^worker-row-[\w-]+$/).map((r) => r.textContent)).toContain(`${row}Connected`),
    );
  });

  it.each([
    { daemon: STUDIO, typed: 'https://studio.example.com/', name: ' ', label: 'Studio Mac' },
    { daemon: QA, typed: 'http://localhost:31500', name: 'Shed', label: 'Shed' },
  ])('renews $daemon.label when its address is added again, and lists it as $label', async (row) => {
    const { daemon, typed, name, label } = row;
    renderRevoked(daemon);
    await verifyUrl(typed);
    await click('daemon-add-continue');
    await type('daemon-add-name', name);
    await submitCode();

    expect(await screen.findByText('Paired')).toBeInTheDocument();
    expect(await host.daemons.list()).toEqual(
      REMOTES.map((d) => (d === daemon ? { ...d, label, device: 'This Mac' } : d)),
    );
    expect(await host.daemons.getToken(daemon.id)).toBe(NEW_TOKEN);
    expect(getActiveDaemon()).toMatchObject({ id: daemon.id, token: NEW_TOKEN });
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
    expect(await screen.findByTestId('daemon-add-unreachable')).toHaveTextContent('Couldn’t reach this address');
    await click('daemon-add-verify');
    expect(await screen.findByText('The server answered.')).toBeInTheDocument();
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
    for (const absent of ['daemon-add-url', 'daemon-add-name']) expect(screen.queryByTestId(absent)).toBeNull();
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
    ['the code is rejected', STUDIO, rejected, 'This code didn’t work. Check it, or generate a new one.', OLD_TOKEN],
    ['the network fails', STUDIO, offline, 'Couldn’t reach the worker. Check that it is on.', OLD_TOKEN],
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
