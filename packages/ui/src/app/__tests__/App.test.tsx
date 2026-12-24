/** The app root with the real shell mounted: what gates it, what it asks the daemon for, and the cards that cover it. */
import type { ReactNode } from 'react';
import { act, render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';

const { h, seed } = vi.hoisted(() => {
  const h = {
    connection: {
      state: 'connected',
      daemonStatus: 'running',
      failure: null as string | null,
      port: 31415 as number | null,
      ready: true,
    },
    connected: false,
    socketListeners: new Set<() => void>(),
    eventListeners: new Set<(event: DaemonEvent) => void>(),
    seeds: [] as string[],
    runtimePort: null as number | null,
    sessionListRouter: vi.fn(),
    initLspPort: vi.fn(() => Promise.resolve()),
  };
  return { h, seed: (name: string) => (port: number) => void h.seeds.push(`${name} ${port}`) };
});

vi.mock('../useConnectionState', () => ({ useConnectionState: () => h.connection }));
vi.mock('../../lib/daemon/ws-client', () => ({
  daemonWs: {
    setPort: vi.fn(),
    connect: vi.fn(),
    onEvent: (listener: (event: DaemonEvent) => void) => {
      h.eventListeners.add(listener);
      return () => h.eventListeners.delete(listener);
    },
    subscribeConnection: (listener: () => void) => {
      h.socketListeners.add(listener);
      return () => h.socketListeners.delete(listener);
    },
    get connected() {
      return h.connected;
    },
  },
}));
vi.mock('@/store/adapters-seed', () => ({ seedAdaptersFor: seed('adapters') }));
vi.mock('@/store/quota-seed', () => ({ seedQuota: seed('quota') }));
vi.mock('@/store/cli-update-seed', () => ({ seedProviderCliStatusesFor: seed('cli') }));
vi.mock('@/store/port-tunnels-seed', () => ({ seedPortTunnels: seed('tunnels') }));
vi.mock('../../lib/lsp', () => ({ initLspPort: h.initLspPort, initAutoConnect: () => () => undefined }));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  AssistantRuntimeProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useAuiState: (select: (state: unknown) => unknown) => select({ threads: { threadItems: [], mainThreadId: null } }),
  useAui: () => ({ threads: { getState: () => ({ mainThreadId: 'main', threadItems: [] }) } }),
}));
vi.mock('../../features/sessions/runtime/use-sessions-thread-list', async () => {
  const { useDaemonPort } = await import('../../features/sessions/runtime/daemon-port-context');
  return { useSessionsThreadList: () => ((h.runtimePort = useDaemonPort()), {}) };
});
vi.mock('../../features/sessions/ws/use-session-list-router', () => ({ useSessionListRouter: h.sessionListRouter }));
vi.mock('../../features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({}) }));
vi.mock('@/features/sessions/SessionSidebar', () => ({ SessionSidebar: () => <div data-testid="sidebar" /> }));
vi.mock('@/features/sessions/ArchiveWorktreeDialog', () => ({
  ArchiveWorktreeDialog: () => <div data-testid="archive-dialog" />,
}));
vi.mock('../../features/sessions/new-thread/ChatSurface', () => ({ ChatSurface: () => <div data-testid="chat" /> }));
vi.mock('../../features/palette/SpotlightPalette', () => ({ SpotlightPalette: () => null }));
vi.mock('@/features/files/DirectoryPickerModal', () => ({ DirectoryPickerModal: () => null }));
vi.mock('../../features/review/LazyReviewPanel', () => ({ LazyReviewPanel: () => null }));
vi.mock('@/features/sessions/TagPopoverHost', () => ({ TagPopoverHost: () => null }));

import type { DaemonEvent, UpdateStatus } from '@qlan-ro/mainframe-types';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { useUiPrefs } from '@/store/ui-prefs';
import { App, STARTUP_CARD_DELAY_MS, STARTUP_CARD_MIN_VISIBLE_MS } from '../App';

const ROUND = ['adapters 31415', 'quota 31415', 'cli 31415', 'tunnels 31415'];
const startupCard = () => screen.queryByTestId('app-waiting-daemon');
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

async function connect(next: Partial<typeof h.connection>, view?: ReturnType<typeof render>) {
  h.connection = { ...h.connection, ...next };
  const app = view ?? render(<App />);
  view?.rerender(<App />);
  await advance(0);
  return app;
}

function setSocket(connected: boolean) {
  h.connected = connected;
  act(() => h.socketListeners.forEach((listener) => listener()));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  h.connection = { state: 'connected', daemonStatus: 'running', failure: null, port: 31415, ready: true };
  h.connected = false;
  h.seeds.length = 0;
  h.runtimePort = null;
});
afterEach(() => vi.useRealTimers());

it('keeps the shell gated until /health passes, behind a card that outlasts the delay', async () => {
  const view = await connect({ state: 'connecting', port: null, ready: false });
  expect(h.initLspPort).not.toHaveBeenCalled();

  // The sidecar opens its port before it accepts requests, so a known port alone must not mount the shell.
  await connect({ port: 31415 }, view);
  expect(h.initLspPort).toHaveBeenCalledTimes(1);
  await advance(STARTUP_CARD_DELAY_MS - 1);
  expect(startupCard()).toBeNull();
  await advance(1);
  expect(startupCard()).toHaveTextContent('Starting up…Connecting to the daemon.');
  await connect({ state: 'disconnected', failure: 'Another program is using port 31415.' }, view);
  expect(startupCard()).toHaveTextContent('Starting up…Another program is using port 31415.');
  expect(screen.queryByTestId('sidebar')).toBeNull();
  expect(h.seeds).toEqual([]);

  await connect({ state: 'connected', failure: null, ready: true }, view);
  expect(h.runtimePort).toBe(31415);
  expect(h.sessionListRouter).toHaveBeenCalled();
  expect(screen.getByTestId('sidebar')).toBeInTheDocument();
  expect(screen.getByTestId('chat-thread-area')).toContainElement(screen.getByTestId('chat'));
  expect(screen.getAllByTestId('archive-dialog')).toHaveLength(1);
  // An app-wide drag region would swallow the clicks on the header controls.
  expect(document.querySelector(':is([data-drag-region], [data-tauri-drag-region]).fixed')).toBeNull();
  await advance(STARTUP_CARD_MIN_VISIBLE_MS - 1);
  expect(startupCard()).not.toBeNull();
  await advance(1);
  expect(startupCard()).toBeNull();
});

it('never shows the startup card when the daemon answers inside the delay', async () => {
  const view = await connect({ state: 'connecting', ready: false });
  await advance(STARTUP_CARD_DELAY_MS - 50);
  await connect({ state: 'connected', ready: true }, view);
  await advance(1000);
  expect(startupCard()).toBeNull();
  expect(screen.getByTestId('sidebar')).toBeInTheDocument();
});

it('covers the mounted shell with a reconnect notice while the local daemon is away', async () => {
  const view = await connect({ state: 'disconnected' });
  const notice = screen.getByTestId('connection-overlay');
  expect(notice).toHaveTextContent('Reconnecting to daemon…Your sessions are safe.');
  await connect({ failure: 'The daemon stopped unexpectedly.' }, view);
  expect(notice).toHaveTextContent('Reconnecting to daemon…The daemon stopped unexpectedly.');
  expect(notice.querySelector('button')).toBeNull();
  expect(screen.getByTestId('sidebar')).toBeInTheDocument();
  await connect({ state: 'connected' }, view);
  expect(screen.queryByTestId('connection-overlay')).toBeNull();
});

it.each<[string, boolean[], number]>([
  ['once when the boot socket connects', [true], 1],
  ['again when the first connect attempt failed', [false, true], 2],
  ['again after every drop', [true, false, true, true, false, true], 3],
])('seeds each catalog %s', async (_case, socket, rounds) => {
  const view = await connect({});
  expect(h.seeds).toEqual(ROUND);
  socket.forEach(setSocket);
  expect(h.seeds).toEqual(Array.from({ length: rounds }, () => ROUND).flat());
  view.unmount();
  setSocket(false);
  setSocket(true);
  expect(h.seeds).toHaveLength(rounds * ROUND.length);
});

it('offers an app update the shell announced once, whether or not the sidebar shows', async () => {
  const host = new FakeHostBridge();
  let announce = (_status: UpdateStatus) => {};
  host.updates.onStatus = async (push) => ((announce = push), () => {});
  setHostForTesting(host);
  onTestFinished(() => {
    resetHostForTesting();
    useUiPrefs.setState({ sidebarVisible: true });
  });
  const showSidebar = (sidebarVisible: boolean) => act(async () => useUiPrefs.setState({ sidebarVisible }));
  const offer = () => screen.getByRole('button', { name: /finish installing version 9\.0\.0/ });

  await showSidebar(false);
  await connect({});
  act(() => announce({ state: 'downloaded', version: '9.0.0' }));
  expect(offer()).toBeInTheDocument();
  await showSidebar(true);
  expect(offer()).toBeInTheDocument();
});

it('toasts the warning a plugin raises', async () => {
  await connect({});
  const title = '#2 Main has open dependencies';
  const event: DaemonEvent = {
    type: 'plugin.notification',
    pluginId: 'todos',
    title,
    body: '#1 Dep',
    level: 'warning',
  };
  act(() => h.eventListeners.forEach((listener) => listener(event)));
  const description = expect.objectContaining({ props: expect.objectContaining({ text: '#1 Dep' }) });
  expect(toast.getToasts()).toContainEqual(expect.objectContaining({ type: 'warning', title, description }));
});
