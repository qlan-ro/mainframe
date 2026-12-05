/**
 * UrlTabInstance — a start that lands after its tab let go of the port (#438).
 *
 * Closing a tab releases its consumer at once. If its start had not reached
 * the daemon yet, that release finds nothing, and the start then claims the
 * tunnel for a tab that is gone, keeping it up with no tab to stop it. The
 * claim must be released when such a start succeeds. Runs the REAL consumer
 * registry; only the HTTP calls are mocked.
 */
import { act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resetHostForTesting } from '@/lib/host';
import { releasePortTunnel, startPortTunnel } from '@/lib/api/tunnel-ports';
import { clearUrlTunnelConsumers, releaseUrlTunnelConsumers } from '@/features/url-tab/tunnel-consumers';
import { tunnelConsumerId } from '@/features/url-tab/tunnel-consumer-id';
import { clearStoredClaims } from '@/features/url-tab/tunnel-claim-registry';
import { UrlTabInstance } from '../UrlTabInstance';
import { installFakeHost, seedStores, setPortEntry, renderTab } from './url-tab-tunnel-harness';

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
}));

const ORIGIN = 'https://abc.trycloudflare.com';
let answerStart: (value: { url: string }) => void = () => {};

beforeEach(() => {
  vi.clearAllMocks();
  clearUrlTunnelConsumers();
  clearStoredClaims();
  installFakeHost();
  seedStores();
  vi.mocked(startPortTunnel).mockImplementation(
    () =>
      new Promise((resolve) => {
        answerStart = resolve;
      }),
  );
  // The close's release reaches the daemon before the start: nothing to release.
  vi.mocked(releasePortTunnel).mockResolvedValue({ released: false, stopped: false });
});

afterEach(() => {
  resetHostForTesting();
});

const releasesOf = (port: number) =>
  vi
    .mocked(releasePortTunnel)
    .mock.calls.filter(([, p, consumer]) => p === port && consumer === tunnelConsumerId('t1'));

describe('UrlTabInstance — a start that succeeds after its tab closed', () => {
  it('releases the claim the late start made', async () => {
    setPortEntry(5173, { state: 'ready', url: ORIGIN, dnsVerified: true });
    const { unmount } = renderTab('http://localhost:5173/');
    expect(startPortTunnel).toHaveBeenCalledTimes(1);

    // A fast close: the tab is released and unmounted while its start is out.
    await act(async () => releaseUrlTunnelConsumers(['t1']));
    unmount();
    expect(releasesOf(5173)).toHaveLength(1);

    await act(async () => answerStart({ url: ORIGIN }));

    expect(releasesOf(5173)).toHaveLength(2);
  });

  it('keeps the claim of a tab that is still showing the port', async () => {
    setPortEntry(5173, { state: 'ready', url: ORIGIN, dnsVerified: true });
    renderTab('http://localhost:5173/');

    await act(async () => answerStart({ url: ORIGIN }));

    expect(releasePortTunnel).not.toHaveBeenCalled();
  });

  it('releases the old port’s late claim after the tab moved to another address', async () => {
    setPortEntry(5173, { state: 'ready', url: ORIGIN, dnsVerified: true });
    const { rerender } = renderTab('http://localhost:5173/');
    const answerOld = answerStart;

    await act(async () => {
      rerender(<UrlTabInstance tabId="t1" url="http://localhost:4000/" visible />);
    });
    const releasedOnRetarget = releasesOf(5173).length;

    await act(async () => answerOld({ url: ORIGIN }));

    expect(releasesOf(5173)).toHaveLength(releasedOnRetarget + 1);
    expect(releasesOf(4000)).toHaveLength(0);
  });
});
