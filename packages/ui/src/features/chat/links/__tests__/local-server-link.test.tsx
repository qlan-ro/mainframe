/** A local server link (#279). Events drive the real store; the start POST stays pending, as the UI must not wait for it. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HTTPS_ORIGINS_UNSUPPORTED, schemeMismatchReason, type DaemonEvent } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';

const DAEMON_PORT = 31415;
const CHAT = 'chat-1';
const f = vi.hoisted(() => ({
  openExternal: vi.fn(async (_url: string) => undefined),
  success: vi.fn(),
  info: vi.fn(),
  dismiss: vi.fn(),
  copy: vi.fn(async (_text: string) => true),
  error: vi.fn(),
  start: vi.fn<(port: number, body: unknown) => Promise<{ url: string }>>(),
  stop: vi.fn<(port: number, target: number) => Promise<void>>(),
  tab: vi.fn(),
  knownPort: 31415 as number | null,
  isLocal: false,
  chatId: 'chat-1' as string | undefined,
}));
vi.mock('@/lib/host', () => ({ useHost: () => ({ shell: { openExternal: f.openExternal } }) }));
vi.mock('@/lib/toast', () => ({ mfToast: { success: f.success, error: f.error, info: f.info, dismiss: f.dismiss } }));
vi.mock('@/lib/editor/copy-reference', () => ({ writeToClipboard: f.copy }));
vi.mock('@/lib/api/tunnel-ports', () => ({
  startPortTunnel: f.start,
  stopPortTunnel: f.stop,
  listPortTunnels: vi.fn(),
}));
vi.mock('@/lib/daemon/ws-client', () => ({ daemonWs: { onEvent: () => () => {} } }));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => 31415,
  useKnownDaemonPort: () => f.knownPort,
}));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => f.isLocal }));
vi.mock('@/features/chat/tools/chat-tool-context', () => ({ useChatId: () => f.chatId }));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: f.tab }));

import { NativeLinkActions } from '../native-link-actions';
import { SmartLink } from '../../smart-actions/SmartLink';
import { Prose } from '../../messages/turn/Prose';
import {
  applyPortTunnelEvent,
  applyPortTunnelSnapshot,
  resetPortTunnels,
  setTunnelDaemonPort,
  usePortTunnelsStore,
} from '@/store/port-tunnels';
import { useUiPrefs } from '@/store/ui-prefs';

const HREF = 'http://localhost:5173/app';
const HTTPS = 'https://localhost:8443/app';
const TUNNEL_URL = 'https://blue-sky-1234.trycloudflare.com';
const TUNNELLED = `${TUNNEL_URL}/app`;

function renderLink(href = HREF) {
  return render(
    <TooltipProvider>
      <SmartLink href={href}>{href}</SmartLink>
    </TooltipProvider>,
  );
}
const link = (name = HREF) => screen.getByRole('link', { name });
const openMenu = (name = HREF) => fireEvent.contextMenu(link(name));
const tunnelState = (port = 5173) => screen.getByTestId(`chat-link-tunnel-state-${port}`).textContent;
const stopRow = () => screen.queryByTestId('chat-link-tunnel-stop-5173');

type Status = Omit<Extract<DaemonEvent, { type: 'tunnel:status' }>, 'type' | 'label'>;
const emit = (event: Status) =>
  act(() => applyPortTunnelEvent({ type: 'tunnel:status', label: 'port:5173', ...event }));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.clearAllMocks();
  Object.assign(f, { knownPort: DAEMON_PORT, isLocal: false, chatId: CHAT });
  // Never settles: the daemon answers over WS long before the start POST resolves.
  f.start.mockReset().mockReturnValue(new Promise(() => {}));
  f.stop.mockReset().mockResolvedValue(undefined);
  useUiPrefs.setState({ openLinksIn: 'browser' });
});
afterEach(() => {
  vi.useRealTimers();
  resetPortTunnels();
  useUiPrefs.setState({ openLinksIn: 'workspace' });
});

describe('a click', () => {
  const ready = { state: 'ready', url: TUNNEL_URL } as const;
  const plainOnly = schemeMismatchReason(8443, 'http', 'https');
  interface Case {
    href?: string;
    target?: 'workspace';
    seams?: Partial<typeof f>;
    /** The tunnel a reload found on the link's port. */
    held?: { state: 'ready'; url: string; scheme?: 'http' };
    httpsOrigins?: boolean;
    tab?: string;
    external?: string;
    starts?: object;
    refused?: string;
  }
  it.each<[string, Case]>([
    ['opens a workspace tab by default, which tunnels for itself', { target: 'workspace', tab: HREF }],
    ['opens the address itself on a local daemon', { seams: { isLocal: true }, external: HREF }],
    ['opens the address itself where no daemon is known', { seams: { knownPort: null }, external: HREF }],
    ['opens the same page through a tunnel that is already up', { held: ready, external: TUNNELLED }],
    ['starts nothing without a chat to start it for', { seams: { chatId: undefined } }],
    // #438: an HTTPS server is never opened through a plain-HTTP origin.
    ['asks for an HTTPS origin', { href: HTTPS, starts: { port: 8443, chatId: CHAT, scheme: 'https' } }],
    ['refuses HTTPS over a plain-HTTP tunnel', { href: HTTPS, held: { ...ready, scheme: 'http' }, refused: plainOnly }],
    ['takes a tunnel naming no scheme for plain HTTP', { href: HTTPS, held: ready, refused: plainOnly }],
    [
      'refuses HTTPS on an older daemon, leaving the tunnel it has',
      { href: HTTPS, held: ready, httpsOrigins: false, refused: HTTPS_ORIGINS_UNSUPPORTED },
    ],
  ])('%s', async (_name, { href = HREF, target, seams, held, httpsOrigins = true, ...expected }) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const port = Number(new URL(href).port);
    Object.assign(f, seams);
    useUiPrefs.setState({ openLinksIn: target ?? 'browser' });
    act(() => setTunnelDaemonPort(DAEMON_PORT, httpsOrigins));
    act(() => applyPortTunnelSnapshot(held ? [{ port, ...held }] : []));
    const before = usePortTunnelsStore.getState().byPort[port];
    renderLink(href);
    await userEvent.click(link(href));

    const { tab, external, starts, refused } = expected;
    expect(f.tab.mock.calls).toEqual(tab ? [[{ type: 'open-url-tab', url: tab }]] : []);
    expect(f.openExternal.mock.calls).toEqual(external ? [[external]] : []);
    expect(f.start.mock.calls).toEqual(starts ? [[DAEMON_PORT, starts]] : []);
    expect(f.error.mock.calls).toEqual(refused ? [['Couldn’t tunnel port 8443', { description: refused }]] : []);
    expect(usePortTunnelsStore.getState().byPort[port]).toBe(before);
  });

  it('refuses HTTPS before launch on an older daemon, and says the tunnel failed', async () => {
    act(() => setTunnelDaemonPort(DAEMON_PORT, false));
    renderLink(HTTPS);
    await userEvent.click(link(HTTPS));
    expect(f.start).not.toHaveBeenCalled();
    openMenu(HTTPS);
    expect(tunnelState(8443)).toBe('Tunnel failed');
  });

  it('starts one tunnel, opened once and for the clicked link alone when its address resolves', async () => {
    const other = 'http://127.0.0.1:5173/other';
    render(
      <TooltipProvider>
        <Prose text={`It runs at ${HREF}`} />
        <SmartLink href={other}>{other}</SmartLink>
      </TooltipProvider>,
    );
    await userEvent.click(link());
    expect(link()).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(link());
    expect(f.start.mock.calls).toEqual([[DAEMON_PORT, { port: 5173, chatId: CHAT, scheme: 'http' }]]);
    expect(f.info.mock.calls).toEqual([
      ['Opening a tunnel to port 5173…', { id: 'port-tunnel-5173', duration: Infinity }],
    ]);

    emit({ state: 'ready', url: TUNNEL_URL });
    expect(f.openExternal).not.toHaveBeenCalled();
    emit({ state: 'dns_verified', url: TUNNEL_URL, dnsVerified: true });
    act(() => void vi.advanceTimersByTime(0));
    expect(f.openExternal.mock.calls).toEqual([[TUNNELLED]]);
    expect(f.success.mock.calls).toEqual([
      ['Tunnel open — anyone with this link can reach port 5173 on the daemon machine', { id: 'port-tunnel-5173' }],
    ]);
  });

  it('opens from a tap on the phone, within 15 seconds though the daemon has not seen the address resolve', async () => {
    render(
      <NativeLinkActions.Provider value={vi.fn()}>
        <SmartLink href={HREF}>{HREF}</SmartLink>
      </NativeLinkActions.Provider>,
    );
    await userEvent.click(link());
    expect(f.start.mock.calls).toEqual([[DAEMON_PORT, { port: 5173, chatId: CHAT, scheme: 'http' }]]);
    emit({ state: 'ready', url: TUNNEL_URL });
    act(() => void vi.advanceTimersByTime(14_000));
    expect(f.openExternal).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1_000));
    expect(f.openExternal.mock.calls).toEqual([[TUNNELLED]]);
  });

  it('takes its message away with the link', async () => {
    const { unmount } = renderLink();
    await userEvent.click(link());
    unmount();
    expect(f.dismiss).toHaveBeenCalledWith('port-tunnel-5173');
  });

  it('does not call a start the user stopped a failure', async () => {
    let cancel = (_: Error) => {};
    f.start.mockReturnValue(new Promise((_, reject) => (cancel = reject)));
    renderLink();
    await userEvent.click(link());
    emit({ state: 'starting' });
    openMenu();
    fireEvent.click(stopRow()!);
    await act(async () => cancel(new Error('Tunnel start cancelled')));
    expect(f.error).not.toHaveBeenCalled();
  });

  it('toasts a failed start once and can be tried again', async () => {
    f.start.mockRejectedValue(new Error('cloudflared is not installed'));
    renderLink();
    await userEvent.click(link());
    await vi.waitFor(() => expect(f.error).toHaveBeenCalled());
    // The daemon's own error event for the same failure must not double-toast.
    emit({ state: 'error', error: 'cloudflared is not installed' });
    expect(f.error.mock.calls).toEqual([
      ['Couldn’t tunnel port 5173', { description: 'cloudflared is not installed' }],
    ]);
    expect(link()).not.toHaveAttribute('aria-busy');
    expect(f.dismiss).toHaveBeenCalledWith('port-tunnel-5173');
    await userEvent.click(link());
    expect(f.start).toHaveBeenCalledTimes(2);
  });
});

it('shows and copies the address as written, and the tunnel’s once there is one', async () => {
  renderLink();
  fireEvent.focus(link());
  const copies = async (address: string) => {
    expect(screen.getByRole('tooltip')).toHaveTextContent(address);
    f.copy.mockClear();
    fireEvent.click(screen.getByTestId('chat-link-copy-url'));
    openMenu();
    fireEvent.click(screen.getByTestId('chat-link-copy'));
    await act(async () => {});
    expect(f.copy.mock.calls).toEqual([[address], [address]]);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    fireEvent.focus(link());
  };
  await copies(HREF);
  emit({ state: 'ready', url: TUNNEL_URL });
  await copies(TUNNELLED);
  emit({ state: 'stopped' });
  await copies(HREF);
  expect(f.start).not.toHaveBeenCalled();
});

it('says how its tunnel stands, offering to stop only a live one', async () => {
  renderLink();

  openMenu();
  expect([tunnelState(), stopRow()]).toEqual(['Opens through a tunnel', null]);
  emit({ state: 'starting' });
  expect(tunnelState()).toBe('Opening tunnel…');
  expect(stopRow()).toBeInTheDocument();
  emit({ state: 'ready', url: TUNNEL_URL });
  f.stop.mockRejectedValueOnce(new Error('daemon unreachable'));
  fireEvent.click(stopRow()!);
  await vi.waitFor(() =>
    expect(f.error).toHaveBeenCalledWith('Couldn’t stop the tunnel on port 5173', {
      description: 'daemon unreachable',
    }),
  );
  openMenu();
  fireEvent.click(stopRow()!);
  expect(f.stop.mock.calls).toEqual([
    [DAEMON_PORT, 5173],
    [DAEMON_PORT, 5173],
  ]);
  // Up until the daemon says otherwise.
  openMenu();
  expect(tunnelState()).toBe('Tunnel open');
  emit({ state: 'stopped' });
  expect(tunnelState()).toBe('Opens through a tunnel');
  emit({ state: 'error', error: 'cloudflared exited' });
  expect([tunnelState(), stopRow()]).toEqual(['Tunnel failed', null]);
});

it('never mentions a tunnel on a local daemon', () => {
  f.isLocal = true;
  renderLink();
  fireEvent.focus(link());
  expect(screen.getByRole('tooltip')).toHaveTextContent(HREF);
  openMenu();
  expect(screen.getByRole('menu')).not.toHaveTextContent(/tunnel/i);
});

it.each([
  ['http://localhost:5173/app', null, true],
  ['http://0.0.0.0:5173/', null, true],
  ['http://localhost:80/', null, false],
  ['https://example.com/5173', null, false],
  // The daemon's own port, as it reports it; the local one only until then.
  ['http://localhost:31415/', null, false],
  ['http://localhost:31415/', 8080, true],
  ['http://localhost:8080/', 8080, false],
])('%s may be tunnelled with the daemon on %s: %s', (href, reported, expected) => {
  act(() => usePortTunnelsStore.setState({ daemonPort: reported }));
  renderLink(href);
  expect(link(href).hasAttribute('data-smart-action-port')).toBe(expected);
});
