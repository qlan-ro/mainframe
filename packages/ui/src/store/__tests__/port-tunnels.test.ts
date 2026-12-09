import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DaemonEvent, PortTunnelsList } from '@qlan-ro/mainframe-types';

const toastError = vi.fn();
vi.mock('@/lib/toast', () => ({ mfToast: { error: (...a: unknown[]) => toastError(...a) } }));

const onEvent = vi.fn<(listener: (event: DaemonEvent) => void) => () => void>(() => () => {});
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: { onEvent: (listener: (event: DaemonEvent) => void) => onEvent(listener) },
}));

const listPortTunnels = vi.fn<(port: number) => Promise<PortTunnelsList>>();
vi.mock('@/lib/api/tunnel-ports', () => ({ listPortTunnels: (port: number) => listPortTunnels(port) }));

import {
  applyPortTunnelDnsCheck,
  applyPortTunnelEvent,
  applyPortTunnelSnapshot,
  clearPortTunnelEntry,
  installPortTunnelSubscriber,
  portTunnelGeneration,
  reportPortTunnelError,
  resetPortTunnels,
  setTunnelDaemonPort,
  usePortTunnelsStore,
} from '../port-tunnels';
import { seedPortTunnels } from '../port-tunnels-seed';

type TunnelEvent = Omit<Extract<DaemonEvent, { type: 'tunnel:status' }>, 'type' | 'label'> & { label?: string };

const OLD = 'https://a.trycloudflare.com';
const NEW = 'https://b.trycloudflare.com';
const entries = () => usePortTunnelsStore.getState().byPort;
const daemonPort = () => usePortTunnelsStore.getState().daemonPort;
const send = (...events: TunnelEvent[]) =>
  events.forEach((e) => applyPortTunnelEvent({ type: 'tunnel:status', label: 'port:5173', ...e }));
const ready = (url = OLD): TunnelEvent => ({ state: 'ready', url });
const dns = (extra: Partial<TunnelEvent> = {}): TunnelEvent => ({ state: 'dns_verified', ...extra });
const unverified = (url = OLD) => ({ state: 'ready', url, dnsVerified: false });
const verified = (url = OLD) => ({ state: 'ready', url, dnsVerified: true });
const timedOut = (url = OLD) => ({ state: 'ready', url, dnsVerified: false, dnsTimedOut: true });

beforeEach(() => {
  resetPortTunnels();
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('applyPortTunnelEvent', () => {
  it.each<[string, TunnelEvent[], Record<number, unknown>]>([
    ['starting records an entry with no url', [{ state: 'starting' }], { 5173: { state: 'starting' } }],
    ['ready records the url, unverified', [ready()], { 5173: unverified() }],
    ['dns_verified without a url keeps the known one', [ready(), dns()], { 5173: verified() }],
    ['dns_verified with no prior ready still verifies', [dns({ url: OLD })], { 5173: verified() }],
    ['a late duplicate ready cannot un-verify', [ready(), dns(), ready()], { 5173: verified() }],
    [
      'error records the daemon message',
      [{ state: 'error', error: 'cloudflared exited' }],
      { 5173: { state: 'error', error: 'cloudflared exited' } },
    ],
    [
      'an error with no detail gets a generic message',
      [{ state: 'error' }],
      { 5173: { state: 'error', error: 'Tunnel failed to start' } },
    ],
    ['stopped removes the entry', [ready(), { state: 'stopped' }], {}],
    ['the daemon-self tunnel is ignored', [{ state: 'ready', label: 'daemon', url: OLD }], {}],
    ['a preview tunnel is ignored', [{ state: 'ready', label: 'preview:abc', url: OLD }], {}],
    ['a malformed port label is ignored', [{ state: 'starting', label: 'port:notaport' }], {}],
    [
      'a check applies to a starting entry that has no url yet',
      [{ state: 'starting' }, dns({ url: OLD })],
      {
        5173: verified(),
      },
    ],
    ['a timed-out DNS check stays unverified', [ready(), dns({ dnsVerified: false })], { 5173: timedOut() }],
    [
      'a timed-out check verifies once a later check resolves',
      [ready(), dns({ dnsVerified: false }), dns({ dnsVerified: false }), dns({ dnsVerified: true })],
      { 5173: verified() },
    ],
    [
      'a check of a replaced tunnel leaves the replacement alone',
      [ready(NEW), dns({ url: OLD, dnsVerified: true })],
      { 5173: unverified(NEW) },
    ],
    [
      'the replacement still applies its own check',
      [ready(NEW), dns({ url: OLD, dnsVerified: true }), dns({ url: NEW, dnsVerified: true })],
      { 5173: verified(NEW) },
    ],
    [
      'an error event never downgrades a live tunnel',
      [ready(), { state: 'error', error: 'edge reconnect' }],
      { 5173: unverified() },
    ],
  ])('%s', (_name, events, expected) => {
    send(...events);
    expect(entries()).toEqual(expected);
  });

  it('a check of a replaced tunnel does not bump the generation', () => {
    send(ready(), { state: 'stopped' }, { state: 'starting' }, ready(NEW));
    const generation = portTunnelGeneration();
    send(dns({ url: OLD, dnsVerified: false }));
    expect(portTunnelGeneration()).toBe(generation);
  });
});

describe('snapshots and DNS rechecks', () => {
  it('a snapshot verifies a ready entry unless its check timed out', () => {
    applyPortTunnelSnapshot([
      { port: 5173, state: 'ready', url: OLD },
      { port: 8080, state: 'ready', url: NEW, dnsVerified: false },
    ]);
    expect(entries()).toEqual({ 5173: verified(), 8080: timedOut(NEW) });
  });

  it('applies a recheck reply only to the still-ready tunnel it is about', () => {
    applyPortTunnelSnapshot([
      { port: 5173, state: 'ready', url: OLD, dnsVerified: false },
      { port: 8080, state: 'ready', url: NEW, dnsVerified: false },
    ]);
    applyPortTunnelDnsCheck(5173, OLD, true);
    applyPortTunnelDnsCheck(8080, OLD, true);
    applyPortTunnelDnsCheck(9000, OLD, true);
    expect(entries()).toEqual({ 5173: verified(), 8080: timedOut(NEW) });
  });
});

describe('clearPortTunnelEntry', () => {
  it('clears an error entry and bumps the generation, but never a ready one', () => {
    send({ state: 'error', error: 'boom' });
    const before = portTunnelGeneration();
    expect(clearPortTunnelEntry(5173)).toBe(true);
    expect(entries()).toEqual({});
    expect(portTunnelGeneration()).toBe(before + 1);

    send(ready());
    const afterReady = portTunnelGeneration();
    expect(clearPortTunnelEntry(5173)).toBe(false);
    expect(entries()).toEqual({ 5173: unverified() });
    expect(portTunnelGeneration()).toBe(afterReady);
  });
});

describe('reportPortTunnelError', () => {
  it('downgrades a starting tunnel and raises one toast for a repeated failure', () => {
    send({ state: 'starting' });
    reportPortTunnelError(5173, 'cloudflared exited');
    reportPortTunnelError(5173, 'cloudflared exited');
    expect(entries()).toEqual({ 5173: { state: 'error', error: 'cloudflared exited' } });
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(toastError).toHaveBeenCalledWith('Couldn’t tunnel port 5173', { description: 'cloudflared exited' });
  });

  it('marks an error a client wrote, and drops the mark when the daemon reports one', () => {
    reportPortTunnelError(5173, 'fetch failed', 'client');
    expect(entries()).toEqual({ 5173: { state: 'error', error: 'fetch failed', errorOrigin: 'client' } });
    reportPortTunnelError(5173, 'cloudflared exited');
    expect(entries()).toEqual({ 5173: { state: 'error', error: 'cloudflared exited' } });
  });

  it('dedupes toasts per port for one second', () => {
    vi.useFakeTimers();
    try {
      reportPortTunnelError(5173, 'cloudflared exited');
      reportPortTunnelError(8080, 'cloudflared exited');
      vi.advanceTimersByTime(999);
      reportPortTunnelError(5173, 'cloudflared exited');
      expect(toastError).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(2);
      reportPortTunnelError(5173, 'cloudflared exited');
      expect(toastError).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never downgrades a live tunnel: no state change, no toast, a warning', () => {
    send(ready());
    reportPortTunnelError(5173, 'edge reconnect');
    expect(entries()).toEqual({ 5173: unverified() });
    expect(toastError).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(
      '[port-tunnels] ignoring an error for the live tunnel on port 5173: edge reconnect',
    );
  });
});

describe('seedPortTunnels', () => {
  it('applies the snapshot and the daemon’s own port', async () => {
    listPortTunnels.mockResolvedValue({
      daemonPort: 31415,
      tunnels: [
        { port: 5173, state: 'ready', url: OLD },
        { port: 8080, state: 'starting' },
      ],
    });
    seedPortTunnels(31415);
    await vi.waitFor(() => expect(daemonPort()).toBe(31415));
    expect(listPortTunnels).toHaveBeenCalledWith(31415);
    expect(entries()).toEqual({ 5173: verified(), 8080: { state: 'starting' } });
  });

  it('does not let a late snapshot resurrect a tunnel a WS event just stopped', async () => {
    let resolveList!: (list: PortTunnelsList) => void;
    listPortTunnels.mockReturnValue(new Promise<PortTunnelsList>((r) => (resolveList = r)));
    send(ready());
    seedPortTunnels(31415);
    send({ state: 'stopped' });
    resolveList({ daemonPort: 31415, tunnels: [{ port: 5173, state: 'ready', url: OLD }] });
    await vi.waitFor(() => expect(daemonPort()).toBe(31415));
    expect(entries()).toEqual({});
  });

  it('discards a superseded in-flight seed', async () => {
    let resolveFirst!: (list: PortTunnelsList) => void;
    listPortTunnels.mockReturnValueOnce(new Promise<PortTunnelsList>((r) => (resolveFirst = r)));
    listPortTunnels.mockResolvedValueOnce({ daemonPort: 31500, tunnels: [{ port: 8080, state: 'ready', url: NEW }] });
    seedPortTunnels(31415);
    seedPortTunnels(31500);
    await vi.waitFor(() => expect(daemonPort()).toBe(31500));
    resolveFirst({ daemonPort: 31415, tunnels: [{ port: 5173, state: 'ready', url: OLD }] });
    await Promise.resolve();
    expect(daemonPort()).toBe(31500);
    expect(entries()).toEqual({ 8080: verified(NEW) });
  });

  it('warns and leaves the store alone when the fetch fails', async () => {
    const failure = new Error('daemon unreachable');
    listPortTunnels.mockRejectedValue(failure);
    send({ state: 'starting' });
    seedPortTunnels(31415);
    await vi.waitFor(() => expect(console.warn).toHaveBeenCalledWith('[port-tunnels] seed failed', failure));
    expect(entries()).toEqual({ 5173: { state: 'starting' } });
    expect(daemonPort()).toBeNull();
  });
});

it('resetPortTunnels clears the entries, the daemon port and the toast dedupe', () => {
  applyPortTunnelSnapshot([{ port: 5173, state: 'ready', url: OLD }]);
  setTunnelDaemonPort(31415);
  reportPortTunnelError(8080, 'cloudflared exited');
  resetPortTunnels();
  expect(entries()).toEqual({});
  expect(daemonPort()).toBeNull();
  reportPortTunnelError(8080, 'cloudflared exited');
  expect(toastError).toHaveBeenCalledTimes(2);
});

it('installPortTunnelSubscriber registers applyPortTunnelEvent, which ignores other events', () => {
  const unsubscribe = () => {};
  onEvent.mockReturnValueOnce(unsubscribe);
  expect(installPortTunnelSubscriber()).toBe(unsubscribe);
  expect(onEvent).toHaveBeenCalledWith(applyPortTunnelEvent);
  applyPortTunnelEvent({ type: 'file:changed', path: '/tmp/x' } as DaemonEvent);
  expect(entries()).toEqual({});
});
