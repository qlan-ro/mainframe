/**
 * UrlTabInstance — recovery from a failed `GET /api/tunnel/ports` (#438
 * criterion 2). Until that seed lands the tab does not know the daemon's own
 * port, so it cannot start a tunnel. A failed or hung seed must surface as an
 * actionable error, and Retry must refetch the list and finish the preview
 * without a reconnect.
 */
import { screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { FakeHostBridge } from '@/lib/host/fake-adapter';
import type { PortTunnelsList } from '@qlan-ro/mainframe-types';
import { resetHostForTesting } from '@/lib/host';
import { usePortTunnelsStore } from '@/store/port-tunnels';
import { PORT_TUNNEL_SEED_TIMEOUT_MS, seedPortTunnels } from '@/store/port-tunnels-seed';
import { listPortTunnels, startPortTunnel } from '@/lib/api/tunnel-ports';
import { clearStoredClaims } from '@/features/url-tab/tunnel-claim-registry';
import { installFakeHost, seedStores, renderTab } from './url-tab-tunnel-harness';

vi.mock('@/features/chat/composer/draft-content/use-add-to-draft', () => ({ useAddToDraft: () => vi.fn() }));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'proj-A', chatId: 'chat-1' }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: () => false }));
vi.mock('@/lib/api/tunnel-ports', () => ({
  startPortTunnel: vi.fn(),
  stopPortTunnel: vi.fn(),
  releasePortTunnel: vi.fn(),
  listPortTunnels: vi.fn(),
}));
vi.mock('@/features/url-tab/tunnel-consumers', () => ({
  registerUrlTunnelConsumer: vi.fn(),
  releaseUrlTunnelConsumers: vi.fn(),
  clearUrlTunnelConsumers: vi.fn(),
  settleLateTunnelClaim: vi.fn(),
}));

const URL = 'http://localhost:5173/app';
const LIST: PortTunnelsList = { tunnels: [], daemonPort: 31415 };

let fakeHost: FakeHostBridge;

beforeEach(() => {
  vi.clearAllMocks();
  clearStoredClaims();
  ({ fakeHost } = installFakeHost());
  seedStores();
  // The boot seed has not landed: the daemon's own port is unknown.
  usePortTunnelsStore.setState({ daemonPort: null, seedError: null });
  vi.mocked(startPortTunnel).mockResolvedValue({ url: 'https://abc.trycloudflare.com' });
});

afterEach(() => {
  vi.useRealTimers();
  resetHostForTesting();
});

describe('UrlTabInstance — a failed tunnel-list seed', () => {
  it('shows an actionable error, and Retry refetches the daemon port and completes the preview', async () => {
    vi.mocked(listPortTunnels).mockRejectedValueOnce(new Error('Network request failed'));
    await act(async () => {
      seedPortTunnels(31415);
    });

    renderTab(URL);

    const failed = screen.getByTestId('url-tab-body-failed');
    expect(failed.textContent).toContain('Couldn’t load the daemon’s tunnel settings: Network request failed');
    expect(startPortTunnel).not.toHaveBeenCalled();

    vi.mocked(listPortTunnels).mockResolvedValueOnce(LIST);
    await act(async () => {
      fireEvent.click(screen.getByTestId('url-tab-retry'));
    });

    expect(listPortTunnels).toHaveBeenCalledTimes(2);
    expect(usePortTunnelsStore.getState().daemonPort).toBe(31415);
    expect(startPortTunnel).toHaveBeenCalledTimes(1);
    expect(fakeHost.preview.mount).toHaveBeenCalledWith(
      expect.anything(),
      'https://abc.trycloudflare.com/app',
      expect.anything(),
    );
  });

  it('turns a seed that never answers into the same error within a bounded time', async () => {
    vi.useFakeTimers();
    vi.mocked(listPortTunnels).mockImplementationOnce(
      (_port, signal) =>
        new Promise<PortTunnelsList>((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    seedPortTunnels(31415);
    renderTab(URL);
    expect(screen.getByTestId('url-tab-body-pending')).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(PORT_TUNNEL_SEED_TIMEOUT_MS + 10);
    });

    expect(screen.getByTestId('url-tab-body-failed').textContent).toContain(
      `no answer after ${PORT_TUNNEL_SEED_TIMEOUT_MS / 1000} seconds`,
    );
    expect(screen.getByTestId('url-tab-retry')).toBeInTheDocument();
  });
});
