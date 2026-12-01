/**
 * A link to an HTTPS dev server on a remote daemon (#438): the tunnel keeps the
 * scheme, is refused before launch where the daemon would downgrade it, and an
 * existing tunnel is reused only when it reaches the server over HTTPS. Same
 * harness as `local-server-link.test.tsx`: the real `store/port-tunnels`, with
 * the start POST mocked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@/components/ui/tooltip';

const openExternal = vi.fn(() => Promise.resolve());
vi.mock('@/lib/host', () => ({ useHost: () => ({ shell: { openExternal } }) }));
vi.mock('@/lib/toast', () => ({ mfToast: { success: vi.fn(), error: vi.fn() } }));

const startPortTunnel = vi.fn<(port: number, body: unknown) => Promise<{ url: string }>>();
vi.mock('@/lib/api/tunnel-ports', () => ({
  startPortTunnel: (port: number, body: unknown) => startPortTunnel(port, body),
  stopPortTunnel: vi.fn(),
  listPortTunnels: vi.fn(),
}));
vi.mock('@/lib/daemon/ws-client', () => ({ daemonWs: { onEvent: () => () => {} } }));

const LOCAL_DAEMON_PORT = 31415;
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({
  useDaemonPort: () => LOCAL_DAEMON_PORT,
  useKnownDaemonPort: () => LOCAL_DAEMON_PORT,
}));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => false }));
vi.mock('@/features/chat/tools/chat-tool-context', () => ({ useChatId: () => 'chat-1' }));
vi.mock('@/store/surface-intents', () => ({ emitSurfaceIntent: vi.fn() }));

import { HTTPS_ORIGINS_UNSUPPORTED } from '@qlan-ro/mainframe-types';
import { mfToast } from '@/lib/toast';
import { SmartLink } from '../../smart-actions/SmartLink';
import {
  applyPortTunnelSnapshot,
  resetPortTunnels,
  setTunnelDaemonPort,
  usePortTunnelsStore,
} from '@/store/port-tunnels';
import { useUiPrefs } from '@/store/ui-prefs';

const TUNNEL_URL = 'https://blue-sky-1234.trycloudflare.com';

function renderLink(href: string) {
  return render(
    <TooltipProvider>
      <SmartLink href={href}>{href}</SmartLink>
    </TooltipProvider>,
  );
}
const link = (name: string) => screen.getByRole('link', { name });

/** A start POST that never settles: the daemon answers over WS long before it resolves. */
function pendingStart(): void {
  startPortTunnel.mockReturnValue(new Promise<{ url: string }>(() => {}));
}

beforeEach(() => {
  vi.clearAllMocks();
  startPortTunnel.mockReset();
  useUiPrefs.setState({ openLinksIn: 'browser' });
});

afterEach(() => {
  resetPortTunnels();
  useUiPrefs.setState({ openLinksIn: 'workspace' });
});

describe('an HTTPS dev server, on a remote daemon (#438)', () => {
  const HTTPS_HREF = 'https://localhost:8443/app';

  it('asks for an HTTPS origin when the daemon supports one', async () => {
    pendingStart();
    act(() => setTunnelDaemonPort(LOCAL_DAEMON_PORT, true));
    renderLink(HTTPS_HREF);
    await userEvent.click(link(HTTPS_HREF));
    expect(startPortTunnel).toHaveBeenCalledWith(31415, { port: 8443, chatId: 'chat-1', scheme: 'https' });
  });

  it('refuses before launch on a daemon that would downgrade it to HTTP', async () => {
    act(() => setTunnelDaemonPort(LOCAL_DAEMON_PORT, false));
    renderLink(HTTPS_HREF);
    await userEvent.click(link(HTTPS_HREF));
    expect(startPortTunnel).not.toHaveBeenCalled();
    fireEvent.contextMenu(link(HTTPS_HREF));
    expect(screen.getByTestId('chat-link-tunnel-state-8443').textContent).toBe('Tunnel failed');
  });

  it('never reuses an older daemon’s tunnel, which names no scheme, for an HTTPS link', async () => {
    // An older daemon: no `httpsOrigins`, and its list entries carry no scheme.
    act(() => setTunnelDaemonPort(LOCAL_DAEMON_PORT, false));
    act(() => applyPortTunnelSnapshot([{ port: 8443, state: 'ready', url: TUNNEL_URL }]));
    renderLink(HTTPS_HREF);
    await userEvent.click(link(HTTPS_HREF));
    expect(openExternal).not.toHaveBeenCalled();
    expect(startPortTunnel).not.toHaveBeenCalled();
  });

  it('reads a tunnel that names no scheme as plain HTTP, even where HTTPS is supported', async () => {
    act(() => setTunnelDaemonPort(LOCAL_DAEMON_PORT, true));
    act(() => applyPortTunnelSnapshot([{ port: 8443, state: 'ready', url: TUNNEL_URL }]));
    renderLink(HTTPS_HREF);
    await userEvent.click(link(HTTPS_HREF));
    expect(openExternal).not.toHaveBeenCalled();
    expect(startPortTunnel).not.toHaveBeenCalled();
  });

  it('never opens an existing plain-HTTP tunnel for an HTTPS link', async () => {
    act(() => setTunnelDaemonPort(LOCAL_DAEMON_PORT, true));
    act(() => applyPortTunnelSnapshot([{ port: 8443, state: 'ready', url: TUNNEL_URL, scheme: 'http' }]));
    renderLink(HTTPS_HREF);
    await userEvent.click(link(HTTPS_HREF));
    expect(openExternal).not.toHaveBeenCalled();
    expect(startPortTunnel).not.toHaveBeenCalled();
  });

  it('tells the user why, and leaves the plain-HTTP tunnel on the port usable, on an older daemon', async () => {
    const tunnel = { port: 8443, state: 'ready' as const, url: TUNNEL_URL };
    act(() => setTunnelDaemonPort(LOCAL_DAEMON_PORT, false));
    act(() => applyPortTunnelSnapshot([tunnel]));
    const before = usePortTunnelsStore.getState().byPort[8443];
    renderLink(HTTPS_HREF);
    await userEvent.click(link(HTTPS_HREF));
    expect(mfToast.error).toHaveBeenCalledWith('Couldn’t tunnel port 8443', {
      description: HTTPS_ORIGINS_UNSUPPORTED,
    });
    expect(usePortTunnelsStore.getState().byPort[8443]).toBe(before);
  });
});
