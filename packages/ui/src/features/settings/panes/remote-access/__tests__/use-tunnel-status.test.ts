// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useTunnelStatus } from '../use-tunnel-status';

let emit: (e: unknown) => void = () => {};
const api = vi.hoisted(() => ({ getTunnelStatus: vi.fn(), startTunnel: vi.fn(), stopTunnel: vi.fn() }));

vi.mock('../../../../../lib/daemon/ws-client', () => ({
  daemonWs: {
    onEvent: (h: (e: unknown) => void) => {
      emit = h;
      return () => {};
    },
  },
}));
vi.mock('../../../../../lib/api/remote-access', () => api);

const PORT = 31415;
const url = 'https://x';
const IDLE = { running: false, url: null, verified: false };
const UNVERIFIED = { running: true, url, verified: false };
const READY = { running: true, url, verified: true };

async function mount() {
  const { result } = renderHook(() => useTunnelStatus(PORT));
  await act(async () => {});
  return result;
}

beforeEach(() => {
  api.getTunnelStatus.mockReset().mockResolvedValue(IDLE);
  api.startTunnel.mockReset();
  api.stopTunnel.mockReset().mockResolvedValue(undefined);
});

it.each([
  ['idle', IDLE],
  ['starting', { ...UNVERIFIED, url: null }],
  ['unreachable', UNVERIFIED],
  ['ready', READY],
])('seeds %s from the REST snapshot', async (state, snapshot) => {
  api.getTunnelStatus.mockResolvedValue(snapshot);
  const result = await mount();
  expect(result.current).toMatchObject({ state, url: snapshot.url, verified: snapshot.verified, loading: false });
});

it('follows the daemon tunnel events and ignores those of other tunnels', async () => {
  const result = await mount();
  const steps: Array<[event: object, expected: object]> = [
    [{ state: 'starting' }, { state: 'starting' }],
    [
      { state: 'ready', url },
      { state: 'verifying', url },
    ],
    [
      { state: 'dns_verified', url, dnsVerified: true },
      { state: 'ready', url },
    ],
    [
      { state: 'dns_verified', url, dnsVerified: false },
      { state: 'unreachable', url },
    ],
    [
      { state: 'error', error: 'x', label: 'other' },
      { state: 'unreachable', url, errorMsg: null },
    ],
    [
      { state: 'error', error: 'boom' },
      { state: 'error', url: null, errorMsg: 'boom' },
    ],
    [
      { state: 'ready', url },
      { state: 'verifying', url, errorMsg: null },
    ],
    [{ state: 'stopped' }, { state: 'idle', url: null }],
  ];
  for (const [event, expected] of steps) {
    act(() => emit({ type: 'tunnel:status', label: 'daemon', ...event }));
    expect(result.current, JSON.stringify(event)).toMatchObject(expected);
  }
});

it('start() converges on the daemon state, stop() returns to idle, and a failed start shows its error', async () => {
  const result = await mount();
  api.startTunnel.mockResolvedValueOnce({ url });
  api.getTunnelStatus.mockResolvedValue(READY);
  await act(async () => void (await result.current.start({ token: 't', url })));
  expect(api.startTunnel).toHaveBeenCalledWith(PORT, { token: 't', url });
  expect(result.current.state).toBe('ready');

  await act(async () => void (await result.current.stop()));
  expect(result.current).toMatchObject({ state: 'idle', url: null });

  api.startTunnel.mockRejectedValueOnce(new Error('nope'));
  await act(async () => void (await result.current.start()));
  expect(result.current).toMatchObject({ state: 'error', errorMsg: 'nope' });
});

it('retryVerify() re-reads the daemon, but a WS stop that lands first wins over the stale snapshot', async () => {
  api.getTunnelStatus.mockResolvedValueOnce(UNVERIFIED).mockResolvedValueOnce(READY);
  const result = await mount();
  await act(() => result.current.retryVerify());
  expect(result.current.state).toBe('ready');

  let settle!: (snapshot: typeof READY) => void;
  api.getTunnelStatus.mockReturnValueOnce(new Promise((resolve) => (settle = resolve)));
  let retry!: Promise<void>;
  act(() => void (retry = result.current.retryVerify()));
  expect(result.current.state).toBe('verifying');
  act(() => emit({ type: 'tunnel:status', state: 'stopped', label: 'daemon' }));
  await act(async () => {
    settle(READY);
    await retry;
  });
  expect(result.current.state).toBe('idle');
});
