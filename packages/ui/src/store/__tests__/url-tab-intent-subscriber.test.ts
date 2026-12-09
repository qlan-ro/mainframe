import { describe, it, expect, vi, beforeEach } from 'vitest';

const startPortTunnel = vi.fn();
const stopPortTunnel = vi.fn<(port: number, portNum: number) => Promise<void>>();
const releasePortTunnel = vi.fn<(port: number, portNum: number, consumerId: string) => Promise<unknown>>();
vi.mock('@/lib/api/tunnel-ports', () => ({
  startPortTunnel: (...a: unknown[]) => startPortTunnel(...a),
  stopPortTunnel: (...a: Parameters<typeof stopPortTunnel>) => stopPortTunnel(...a),
  releasePortTunnel: (...a: Parameters<typeof releasePortTunnel>) => releasePortTunnel(...a),
  listPortTunnels: vi.fn(),
}));

import { emitSurfaceIntent, onSurfaceIntent } from '../surface-intents';
import { useActiveBasesStore } from '../active-bases-store';
import { useLayoutStore } from '../layout';
import { subscribeToUrlTabIntents } from '../url-tab-intent-subscriber';
import { clearUrlTunnelConsumers, registerUrlTunnelConsumer } from '@/features/url-tab/tunnel-consumers';
import type { RunTab } from '../run-pane';

const store = () => useLayoutStore.getState();
const tabs = () => store().run?.panes[0]!.tabs ?? [];

function seedRun(list: RunTab[]): void {
  useLayoutStore.setState({
    layout: { top: ['chat', 'workspace'], topFlex: {} },
    run: { dir: 'v', flex: [1, 1], panes: [{ id: 'pane-1', active: list[0]!.id, tabs: list }] },
  });
}

beforeEach(() => {
  stopPortTunnel.mockReset().mockResolvedValue(undefined);
  releasePortTunnel.mockReset().mockResolvedValue({ released: true, stopped: false });
  startPortTunnel.mockReset();
  clearUrlTunnelConsumers();
  useActiveBasesStore.setState({ bases: {}, scopeKey: null });
  useLayoutStore.setState({
    layout: { top: ['chat'], topFlex: {} },
    run: null,
    sessions: new Map(),
    activeSessionId: null,
  });
});

describe('subscribeToUrlTabIntents', () => {
  it('opens one tab per URL and scope, with a valid webview label, lighting the workspace', () => {
    const otherListener = vi.fn();
    const off = onSurfaceIntent(otherListener);
    const unsub = subscribeToUrlTabIntents();
    emitSurfaceIntent({ type: 'open-url-tab', url: 'http://localhost:5173/' });
    emitSurfaceIntent({ type: 'open-url-tab', url: 'http://localhost:5173/' });
    const [tab] = tabs();
    expect(tabs()).toHaveLength(1);
    expect(tab!).toMatchObject({ url: 'http://localhost:5173/', title: 'localhost:5173' });
    expect(tab!.id).toMatch(/^url-[A-Za-z0-9_-]+$/);
    expect(store().run!.panes[0]!.active).toBe(tab!.id);
    expect(store().layout.top).toContain('workspace');

    emitSurfaceIntent({ type: 'open-url-tab', url: 'http://localhost:5173/other' });
    emitSurfaceIntent({ type: 'open-url-tab', url: 'https://claude.ai/artifact/abc', title: 'Coffee Pricing' });
    useActiveBasesStore.setState({ scopeKey: 'scope-b' });
    emitSurfaceIntent({ type: 'open-url-tab', url: 'http://localhost:5173/' });
    expect(tabs()).toHaveLength(4);
    expect(tabs()[2]!.title).toBe('Coffee Pricing');

    unsub();
    emitSurfaceIntent({ type: 'open-url-tab', url: 'http://localhost:9000/' });
    expect(tabs()).toHaveLength(4);
    expect(otherListener).toHaveBeenCalledTimes(6);
    off();
  });

  it('creates no tab for an unnormalizable URL', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unsub = subscribeToUrlTabIntents();
    emitSurfaceIntent({ type: 'open-url-tab', url: 'javascript:alert(1)' });
    expect(store().run).toBeNull();
    warn.mockRestore();
    unsub();
  });
});

describe('URL tab tunnel release', () => {
  beforeEach(() => {
    seedRun([{ id: 'url-a', kind: 'url', title: 'a', url: 'http://localhost:5173/a', scopeKey: 'scope-a' }]);
    registerUrlTunnelConsumer('url-a', { port: 5173, started: true, daemonHttpPort: 31415 });
  });

  // The daemon decides whether anyone else still holds the port (#438), so a removal only releases.
  it.each([
    ['closeRunTab', () => store().closeRunTab('pane-1', 'url-a')],
    ['closePane', () => store().closePane('pane-1')],
    ['releaseRunScope', () => store().releaseRunScope('scope-a')],
  ])('%s releases the tab’s own consumer and never stops the tunnel', (_name, remove) => {
    remove();
    expect(releasePortTunnel).toHaveBeenCalledTimes(1);
    expect(releasePortTunnel).toHaveBeenCalledWith(31415, 5173, expect.stringMatching(/:url-a$/));
    expect(stopPortTunnel).not.toHaveBeenCalled();
  });

  it('closeRunTab releases only the closed tab when another tab holds the same port', () => {
    seedRun([
      { id: 'url-a', kind: 'url', title: 'a', url: 'http://localhost:5173/a', scopeKey: 'scope-a' },
      { id: 'url-b', kind: 'url', title: 'b', url: 'http://localhost:5173/b', scopeKey: 'scope-a' },
    ]);
    registerUrlTunnelConsumer('url-b', { port: 5173, started: false, daemonHttpPort: 31415 });
    store().closeRunTab('pane-1', 'url-a');
    expect(releasePortTunnel).toHaveBeenCalledTimes(1);
    expect(releasePortTunnel).toHaveBeenCalledWith(31415, 5173, expect.stringMatching(/:url-a$/));
  });

  it('hiding the workspace releases nothing and keeps the tab', () => {
    store().toggleSurface('workspace');
    expect(releasePortTunnel).not.toHaveBeenCalled();
    expect(stopPortTunnel).not.toHaveBeenCalled();
    expect(tabs().map((t) => t.id)).toEqual(['url-a']);
  });
});

describe('setUrlTabTarget', () => {
  it('focuses a same-scope sibling holding the URL, otherwise retargets the tab in place', () => {
    seedRun([
      { id: 'url-a', kind: 'url', title: 'localhost', url: 'http://localhost:3000', scopeKey: 'p:/a' },
      { id: 'url-b', kind: 'url', title: 'example', url: 'https://example.com', scopeKey: 'p:/a' },
      { id: 'url-c', kind: 'url', title: 'other scope', url: 'http://localhost:4000', scopeKey: 'p:/b' },
    ]);
    store().setUrlTabTarget('url-a', 'https://example.com', 'example');
    expect(store().run!.panes[0]!.active).toBe('url-b');
    expect(tabs()[0]!.url).toBe('http://localhost:3000');

    store().setUrlTabTarget('url-a', 'http://localhost:4000', 'localhost:4000');
    expect(tabs()[0]).toMatchObject({ id: 'url-a', url: 'http://localhost:4000', title: 'localhost:4000' });

    const before = store().run;
    store().setUrlTabTarget('nope', 'http://localhost:5000', 'localhost:5000');
    expect(store().run).toBe(before);
  });
});
