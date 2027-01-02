/**
 * Scaffolding for the `UrlTabInstance` tests: the mocked boundaries (HTTP, active chat, daemon
 * target), a fake webview host, and a remote daemon with no tunnels before each test. The tunnel
 * stores and registries are real. Import it before anything that loads a mocked module.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import type { HostBridge, LaunchConfiguration, PreviewHandle } from '@qlan-ro/mainframe-types';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { HostProvider, resetHostForTesting, setHostForTesting } from '@/lib/host';
import { useDaemonIsLocal } from '@/lib/daemon/use-daemon-is-local';
import { releasePortTunnel, startPortTunnel, stopPortTunnel } from '@/lib/api/tunnel-ports';
import { TooltipProvider } from '@/components/ui/tooltip';
import { applyPortTunnelEvent, usePortTunnelsStore } from '@/store/port-tunnels';
import { clearUrlTunnelConsumers, releaseUrlTunnelConsumers } from '../tunnel-consumers';
import { UrlTabInstance } from '../UrlTabInstance';

vi.mock('@/features/chat/runtime/use-active-thread-id', () => ({ useActiveThreadId: () => 'chat' }));
vi.mock('@/features/chat/composer/draft-content/use-add-to-draft', () => {
  const add = vi.fn();
  return { useAddToDraft: () => add };
});
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: 'proj-A', chatId: 'chat-1' }),
}));
vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));
/** The project's launch configurations and what runs. Its folder is `/p/a`. */
const launchFake = vi.hoisted(() => ({
  configs: [] as Partial<LaunchConfiguration>[],
  statuses: {} as Record<string, string>,
}));
export const launch = launchFake;
vi.mock('@/lib/api/launch', () => ({
  fetchLaunchConfigs: async () => launchFake.configs,
  fetchLaunchStatuses: async () => ({ statuses: launchFake.statuses, tunnelUrls: {}, effectivePath: '/p/a' }),
}));
vi.mock('@/lib/daemon/use-daemon-is-local', () => ({ useDaemonIsLocal: vi.fn() }));
vi.mock('@/lib/api/tunnel-ports', () => ({
  listPortTunnels: vi.fn(),
  startPortTunnel: vi.fn(),
  stopPortTunnel: vi.fn(),
  releasePortTunnel: vi.fn(),
  verifyPortTunnelDns: vi.fn(),
}));

/** The tunnel every start answers with unless a test says otherwise. */
export const ORIGIN = 'https://abc.trycloudflare.com';

export const handle = {
  setVisible: vi.fn(),
  compositesAboveDom: false,
  navigate: vi.fn((_url: string) => Promise.resolve()),
  capture: vi.fn(() => Promise.resolve(new Uint8Array())),
  startInspect: vi.fn(() => Promise.resolve()),
  onInspect: vi.fn(() => () => {}),
  onRegionSelect: vi.fn(() => () => {}),
  onNavigate: vi.fn<PreviewHandle['onNavigate']>(() => () => {}),
  refit: vi.fn(),
  reanchor: vi.fn(),
  setDevice: vi.fn(),
  destroy: vi.fn(),
} satisfies PreviewHandle;
export const mount = vi.fn<HostBridge['preview']['mount']>(() => handle);
const host = new FakeHostBridge();
Object.assign(host.preview, { mount });

beforeEach(() => {
  vi.clearAllMocks();
  clearUrlTunnelConsumers();
  setHostForTesting(host);
  usePortTunnelsStore.setState({ byPort: {}, daemonPort: 31415, seedError: null, httpsOrigins: false, generation: 0 });
  vi.mocked(useDaemonIsLocal).mockReturnValue(false);
  vi.mocked(startPortTunnel).mockResolvedValue({ url: ORIGIN });
  vi.mocked(stopPortTunnel).mockResolvedValue(undefined);
  vi.mocked(releasePortTunnel).mockResolvedValue({ released: true, stopped: false });
});

afterEach(() => {
  vi.useRealTimers();
  resetHostForTesting();
});

/** Renders a tab, `t1` unless told otherwise. Nothing async has run yet: its start is out but not answered. */
export function renderTab(url: string, { visible = true, tabId = 't1' } = {}) {
  const tab = (tabUrl: string, tabVisible: boolean) => (
    <UrlTabInstance tabId={tabId} url={tabUrl} visible={tabVisible} />
  );
  const { rerender, unmount } = render(tab(url, visible), {
    wrapper: ({ children }) => (
      <HostProvider host={host}>
        <TooltipProvider>{children}</TooltipProvider>
      </HostProvider>
    ),
  });
  return {
    unmount,
    show: (nextUrl: string, nextVisible = true) => act(async () => rerender(tab(nextUrl, nextVisible))),
  };
}

/** Lets every answered request land. */
export const settle = () => act(async () => {});

export const clickRetry = () => act(async () => void fireEvent.click(screen.getByTestId('url-tab-retry')));

/** What closing the tab does to its tunnel; the unmount is separate. */
export const closeTab = () => act(async () => releaseUrlTunnelConsumers(['t1']));

type TunnelEvent = Extract<Parameters<typeof applyPortTunnelEvent>[0], { type: 'tunnel:status' }>;

/** A `tunnel:status` broadcast, about port 5173 unless told otherwise. */
export function daemonSays(
  state: TunnelEvent['state'],
  { port = 5173, ...rest }: { port?: number } & Partial<Omit<TunnelEvent, 'type' | 'state' | 'label'>> = {},
): void {
  act(() => applyPortTunnelEvent({ type: 'tunnel:status', state, label: `port:${port}`, ...rest }));
}

/** Everything the webview was pointed at: each mount, then each later navigation. */
export function shownUrls(): string[] {
  return [...mount.mock.calls.map((call) => call[1]), ...handle.navigate.mock.calls.map((call) => call[0])];
}
