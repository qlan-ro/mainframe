/**
 * UrlTabInstance — a tunnel replaced on the tab's port (#438).
 *
 * The daemon's answer to this tab's start is what makes the tab a consumer of
 * that tunnel. When another tunnel replaces it on the same port (the tab may
 * miss the `stopped` event and see the replacement only in the next snapshot),
 * the old answer says nothing about the new tunnel: the tab must join again
 * before it shows it, or closing the replacement's last real holder stops the
 * preview this tab is displaying.
 */
import { act, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { PreviewHandle } from '@qlan-ro/mainframe-types';
import type { FakeHostBridge } from '@/lib/host/fake-adapter';
import { resetHostForTesting } from '@/lib/host';
import { startPortTunnel } from '@/lib/api/tunnel-ports';
import { registerUrlTunnelConsumer } from '@/features/url-tab/tunnel-consumers';
import { clearStoredClaims } from '@/features/url-tab/tunnel-claim-registry';
import { applyPortTunnelSnapshot } from '@/store/port-tunnels';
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
  releasePortTunnel: vi.fn().mockResolvedValue({ released: true, stopped: false }),
}));
vi.mock('@/features/url-tab/tunnel-consumers', () => ({
  registerUrlTunnelConsumer: vi.fn(),
  releaseUrlTunnelConsumers: vi.fn(),
  clearUrlTunnelConsumers: vi.fn(),
  settleLateTunnelClaim: vi.fn(),
}));

const FIRST = 'https://first.trycloudflare.com';
const REPLACEMENT = 'https://replacement.trycloudflare.com';
const answers: Array<(value: { url: string }) => void> = [];

let fakeHost: FakeHostBridge;
let fakeHandle: PreviewHandle;

beforeEach(() => {
  vi.clearAllMocks();
  clearStoredClaims();
  answers.length = 0;
  ({ fakeHost, fakeHandle } = installFakeHost());
  seedStores();
  vi.mocked(startPortTunnel).mockImplementation(
    () =>
      new Promise((resolve) => {
        answers.push(resolve);
      }),
  );
});

afterEach(() => {
  resetHostForTesting();
});

/** Everything the preview was pointed at: its first load and every later navigation. */
function shownUrls(): string[] {
  const mounted = (vi.mocked(fakeHost.preview.mount).mock.calls as unknown as unknown[][]).map((call) =>
    String(call[1]),
  );
  const navigated = vi.mocked(fakeHandle.navigate).mock.calls.map((call) => call[0]);
  return [...mounted, ...navigated];
}

describe('UrlTabInstance — a replacement tunnel on the same port', () => {
  it('joins the replacement before showing it', async () => {
    setPortEntry(5173, { state: 'ready', url: FIRST, dnsVerified: true });
    renderTab('http://localhost:5173/');
    await act(async () => answers[0]?.({ url: FIRST }));
    expect(shownUrls()).toEqual([`${FIRST}/`]);

    // The `stopped` event was missed: the next snapshot carries the replacement.
    await act(async () => {
      applyPortTunnelSnapshot([{ port: 5173, state: 'ready', url: REPLACEMENT, dnsVerified: true }]);
    });

    expect(startPortTunnel).toHaveBeenCalledTimes(2);
    expect(shownUrls()).not.toContain(`${REPLACEMENT}/`);
    expect(screen.getByTestId('url-tab-body-pending')).toBeInTheDocument();

    await act(async () => answers[1]?.({ url: REPLACEMENT }));

    expect(shownUrls()).toContain(`${REPLACEMENT}/`);
    expect(screen.queryByTestId('url-tab-body-pending')).toBeNull();
  });

  it('does not keep the right to stop a tunnel it did not start', async () => {
    renderTab('http://localhost:5173/');
    await act(async () => setPortEntry(5173, { state: 'starting' }));
    await act(async () => setPortEntry(5173, { state: 'ready', url: FIRST, dnsVerified: true }));
    await act(async () => answers[0]?.({ url: FIRST }));
    expect(registerUrlTunnelConsumer).toHaveBeenLastCalledWith('t1', {
      port: 5173,
      started: true,
      daemonHttpPort: 31415,
    });

    await act(async () => {
      applyPortTunnelSnapshot([{ port: 5173, state: 'ready', url: REPLACEMENT, dnsVerified: true }]);
    });
    await act(async () => answers[1]?.({ url: REPLACEMENT }));

    expect(registerUrlTunnelConsumer).toHaveBeenLastCalledWith('t1', {
      port: 5173,
      started: false,
      daemonHttpPort: 31415,
    });
  });
});
