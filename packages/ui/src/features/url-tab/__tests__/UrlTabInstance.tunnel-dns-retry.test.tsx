/**
 * UrlTabInstance — a tunnel whose DNS check timed out (#438 criterion 6).
 *
 * The daemon reports `dnsVerified: false` when its DNS wait runs out. The tab
 * keeps loading the tunnel (it may still work) but offers a recheck, and only
 * treats DNS as verified — reloading the page once — when a check succeeds.
 */
import { screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { PreviewHandle } from '@qlan-ro/mainframe-types';
import { resetHostForTesting } from '@/lib/host';
import { applyPortTunnelEvent, usePortTunnelsStore } from '@/store/port-tunnels';
import { startPortTunnel, verifyPortTunnelDns } from '@/lib/api/tunnel-ports';
import { clearStoredClaims } from '@/features/url-tab/tunnel-claim-registry';
import { mfToast } from '@/lib/toast';
import { installFakeHost, seedStores, renderTab } from './url-tab-tunnel-harness';

vi.mock('@/features/chat/composer/draft-content/use-add-to-draft', () => ({ useAddToDraft: () => vi.fn() }));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'proj-A', chatId: 'chat-1' }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => false }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/lib/api/tunnel-ports', () => ({
  startPortTunnel: vi.fn(),
  stopPortTunnel: vi.fn(),
  releasePortTunnel: vi.fn(),
  verifyPortTunnelDns: vi.fn(),
}));
vi.mock('@/features/url-tab/tunnel-consumers', () => ({
  registerUrlTunnelConsumer: vi.fn(),
  releaseUrlTunnelConsumers: vi.fn(),
  clearUrlTunnelConsumers: vi.fn(),
}));

const URL = 'http://localhost:5173/app';
const ORIGIN = 'https://abc.trycloudflare.com';
const TUNNELLED = `${ORIGIN}/app`;

let fakeHandle: PreviewHandle;

function dnsEvent(dnsVerified: boolean): void {
  act(() =>
    applyPortTunnelEvent({
      type: 'tunnel:status',
      state: 'dns_verified',
      label: 'port:5173',
      url: ORIGIN,
      dnsVerified,
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  clearStoredClaims();
  ({ fakeHandle } = installFakeHost());
  seedStores();
  vi.mocked(startPortTunnel).mockResolvedValue({ url: ORIGIN });
  // Another tab already holds a ready tunnel whose DNS check is still running.
  act(() => applyPortTunnelEvent({ type: 'tunnel:status', state: 'ready', label: 'port:5173', url: ORIGIN }));
});

afterEach(() => {
  resetHostForTesting();
});

describe('UrlTabInstance — a DNS timeout, then recovery', () => {
  it('offers a recheck after the timeout and treats DNS as verified only when it succeeds', async () => {
    renderTab(URL);
    expect(screen.queryByTestId('url-tab-dns-notice')).toBeNull();

    dnsEvent(false);
    expect(usePortTunnelsStore.getState().byPort[5173]?.dnsVerified).toBe(false);
    expect(screen.getByTestId('url-tab-dns-notice')).toBeInTheDocument();
    expect(screen.getByTestId('url-tab-body-loaded')).toBeInTheDocument();
    expect(fakeHandle.navigate).not.toHaveBeenCalled();

    // First retry: DNS still does not resolve. Nothing is verified, no reload.
    vi.mocked(verifyPortTunnelDns).mockResolvedValueOnce({ dnsVerified: false });
    await act(async () => {
      fireEvent.click(screen.getByTestId('url-tab-dns-retry'));
    });
    expect(verifyPortTunnelDns).toHaveBeenCalledWith(31415, 5173);
    expect(usePortTunnelsStore.getState().byPort[5173]?.dnsVerified).toBe(false);
    expect(screen.getByTestId('url-tab-dns-notice')).toBeInTheDocument();
    expect(fakeHandle.navigate).not.toHaveBeenCalled();

    // Second retry: it resolves. The notice goes and the page reloads once.
    vi.mocked(verifyPortTunnelDns).mockResolvedValueOnce({ dnsVerified: true });
    await act(async () => {
      fireEvent.click(screen.getByTestId('url-tab-dns-retry'));
    });
    expect(usePortTunnelsStore.getState().byPort[5173]?.dnsVerified).toBe(true);
    expect(screen.queryByTestId('url-tab-dns-notice')).toBeNull();
    expect(fakeHandle.navigate).toHaveBeenCalledTimes(1);
    expect(fakeHandle.navigate).toHaveBeenCalledWith(TUNNELLED);
  });

  it('recovers from the daemon’s own broadcast too', () => {
    renderTab(URL);
    dnsEvent(false);
    expect(screen.getByTestId('url-tab-dns-notice')).toBeInTheDocument();

    dnsEvent(true);

    expect(screen.queryByTestId('url-tab-dns-notice')).toBeNull();
    expect(fakeHandle.navigate).toHaveBeenCalledTimes(1);
  });

  it('says so when the recheck itself fails, and keeps the notice', async () => {
    renderTab(URL);
    dnsEvent(false);
    vi.mocked(verifyPortTunnelDns).mockRejectedValueOnce(new Error('Network request failed'));

    await act(async () => {
      fireEvent.click(screen.getByTestId('url-tab-dns-retry'));
    });

    expect(mfToast.error).toHaveBeenCalledWith('Couldn’t check the tunnel for port 5173', {
      description: 'Network request failed',
    });
    expect(screen.getByTestId('url-tab-dns-notice')).toBeInTheDocument();
  });
});
