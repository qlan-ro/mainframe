// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { FakeHostBridge } from '../../lib/host/fake-adapter';
import { resetHostForTesting, setHostForTesting } from '../../lib/host';
import { getActiveDaemon, setActiveDaemon } from '../../lib/daemon/active-daemon';
import { consumeBootFetch } from '../../lib/daemon/boot-preflight';
import { startBootChatPrewarm } from '../../features/sessions/runtime/boot-chat-prewarm';
import { markOffline, recordWorker, useWorkerSessions } from '../../features/sessions/runtime/worker-sessions';
import { prewarmBeforeMount } from '../boot-local';
import { BOOT_POLL_INTERVAL_MS, BOOT_POLL_WINDOW_MS, useConnectionState } from '../useConnectionState';

vi.mock('../../features/sessions/runtime/boot-chat-prewarm', () => ({ startBootChatPrewarm: vi.fn() }));
vi.mock('../../lib/daemon/active-daemon', async (original) => {
  const actual = await original<typeof import('../../lib/daemon/active-daemon')>();
  return { ...actual, setActiveDaemon: vi.fn(actual.setActiveDaemon) };
});

const POLL_MS = 2000;
const HEALTH_URL = 'http://127.0.0.1:31415/health';
const daemonPort = vi.fn<() => Promise<number>>();
const health = vi.fn<(url: string) => Promise<Response>>();
const PROJECTS_URL = 'http://127.0.0.1:31415/api/projects';
const OWN_PID = 4242;
const answer = (ok: boolean, pid = OWN_PID): Response => {
  const response: Response = { ok, clone: () => response, json: async () => ({ pid }) } as Response;
  return response;
};
const refused = new TypeError('connection refused');
let host: FakeHostBridge;

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
async function boot() {
  const { result } = renderHook(() => useConnectionState());
  await advance(0);
  return result;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', health);
  daemonPort.mockResolvedValue(31415);
  health.mockResolvedValue(answer(true));
  host = new FakeHostBridge();
  host.daemon.port = daemonPort;
  host.daemon.status = async () => 'ready';
  setHostForTesting(host);
});

afterEach(() => {
  delete window.__MF_BOOT_PREFLIGHT__;
  delete window.__MAINFRAME_BOOT_PORT__;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  resetHostForTesting();
});

it('reports a missing daemon port instead of hanging on connecting, and recovers on a retry', async () => {
  daemonPort.mockRejectedValueOnce(new Error('no port'));
  const result = await boot();
  expect(result.current).toMatchObject({
    state: 'disconnected',
    daemonStatus: 'unavailable',
    port: null,
    ready: false,
  });

  await advance(POLL_MS);
  expect(result.current).toMatchObject({ state: 'connected', daemonStatus: 'ready', port: 31415, ready: true });
});

it('seeds the local target once, then prewarms once, and stays ready through a later disconnect', async () => {
  const result = await boot();
  await advance(POLL_MS * 3);
  expect(result.current).toMatchObject({ state: 'connected', ready: true });
  expect(vi.mocked(setActiveDaemon).mock.calls).toEqual([
    [{ id: 'local', kind: 'local', label: 'This Mac', baseUrl: 'http://127.0.0.1:31415', token: null }],
  ]);
  expect(getActiveDaemon().baseUrl).toBe('http://127.0.0.1:31415');
  expect(vi.mocked(startBootChatPrewarm).mock.calls).toEqual([[31415]]);
  expect(vi.mocked(setActiveDaemon).mock.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(startBootChatPrewarm).mock.invocationCallOrder[0]!,
  );

  health.mockResolvedValue(answer(false));
  await advance(POLL_MS);
  expect(result.current).toMatchObject({ state: 'disconnected', ready: true });
});

it('notices a just-started daemon within a boot poll, then goes back to the slow poll', async () => {
  // The shell reports the daemon before it listens: the first asks are refused or unhealthy.
  health.mockRejectedValueOnce(refused).mockResolvedValueOnce(answer(false));
  const result = await boot();
  // The daemon binds IPv4 loopback only; `localhost` may resolve to ::1 and never answer.
  expect(health).toHaveBeenCalledWith(HEALTH_URL, expect.anything());
  await advance(BOOT_POLL_INTERVAL_MS);
  expect(result.current.ready).toBe(false);
  expect(startBootChatPrewarm).not.toHaveBeenCalled();

  await advance(BOOT_POLL_INTERVAL_MS + 10);
  expect(result.current.ready).toBe(true);
  expect(startBootChatPrewarm).toHaveBeenCalledTimes(1);
  const asks = health.mock.calls.length;
  await advance(1000);
  expect(health).toHaveBeenCalledTimes(asks);
});

it('falls back to the slow poll when the daemon never answers within the boot window', async () => {
  health.mockRejectedValue(refused);
  await boot();
  await advance(1000);
  expect(health.mock.calls.length).toBeGreaterThanOrEqual(8);

  await advance(BOOT_POLL_WINDOW_MS);
  const asks = health.mock.calls.length;
  await advance(POLL_MS * 2);
  expect(health.mock.calls.length - asks).toBeLessThanOrEqual(2);
});

it('starts history before mounting the shell and hands it over on the same connection', async () => {
  vi.stubGlobal(
    'WebSocket',
    class {
      readyState = 1;
      close() {}
    },
  );
  window.__MAINFRAME_BOOT_PORT__ = 31415;
  window.__MF_BOOT_PREFLIGHT__ = {
    port: 31415,
    fetches: { [`GET ${HEALTH_URL}`]: { promise: Promise.resolve(answer(true)), failed: false } },
    sockets: {},
  };
  prewarmBeforeMount();
  await advance(0);
  expect(getActiveDaemon().baseUrl).toBe('http://127.0.0.1:31415');
  expect(startBootChatPrewarm).toHaveBeenCalledTimes(1);
  const result = await boot();
  expect(result.current.ready).toBe(true);
  expect(startBootChatPrewarm).toHaveBeenCalledTimes(1);
  expect(setActiveDaemon).toHaveBeenCalledTimes(1);
});

it('stays out of a daemon that is not its own, and drops what the preflight got from it', async () => {
  const theirs = answer(true, 900);
  const reason = 'Another program is using port 31415. Mainframe starts once that port is free.';
  host.daemon.owns = async (pid) => pid === OWN_PID;
  host.daemon.failure = async () => reason;
  health.mockResolvedValue(theirs);
  const early = () => ({ promise: Promise.resolve(theirs), failed: false });
  window.__MAINFRAME_BOOT_PORT__ = 31415;
  window.__MF_BOOT_PREFLIGHT__ = {
    port: 31415,
    fetches: { [`GET ${HEALTH_URL}`]: early(), [`GET ${PROJECTS_URL}`]: early() },
    sockets: {},
  };
  prewarmBeforeMount();
  const result = await boot();
  expect(result.current).toMatchObject({ state: 'disconnected', failure: reason, ready: false });
  expect(startBootChatPrewarm).not.toHaveBeenCalled();
  expect(consumeBootFetch(PROJECTS_URL)).toBeNull();

  health.mockResolvedValue(answer(true));
  await advance(BOOT_POLL_INTERVAL_MS);
  expect(result.current).toMatchObject({ state: 'connected', failure: null, ready: true });
  health.mockResolvedValue(theirs);
  await advance(POLL_MS);
  expect(result.current).toMatchObject({ state: 'disconnected', failure: reason });
});

it('says why this computer’s daemon is down until it answers again, and nothing about it for a remote one', async () => {
  const reason = 'Mainframe’s worker stopped unexpectedly. Starting it again.';
  host.daemon.failure = async () => reason;
  const result = await boot();
  expect(result.current.failure).toBeNull();

  health.mockRejectedValue(refused);
  await advance(POLL_MS);
  expect(result.current).toMatchObject({ state: 'disconnected', failure: reason });
  health.mockResolvedValue(answer(true));
  await advance(POLL_MS);
  expect(result.current).toMatchObject({ state: 'connected', failure: null });

  health.mockRejectedValue(refused);
  setActiveDaemon({ id: 'r', kind: 'remote', label: 'Studio', baseUrl: 'https://studio.example', token: 't' });
  await advance(POLL_MS);
  expect(result.current).toMatchObject({ state: 'disconnected', failure: null });
});

it('stays connected to a project gateway through ticket renewal', async () => {
  const result = await boot();
  const worker = { id: 'workspace:trial', baseUrl: 'https://test.invalid', kind: 'remote' as const, label: 'Test' };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    return answer(
      url === worker.baseUrl + '/health' &&
        headers.get('authorization') === 'Bearer ' + getActiveDaemon().token &&
        init.redirect === 'error',
    );
  });
  setActiveDaemon({ ...worker, token: 'first' });
  await advance(POLL_MS);
  expect(result.current.state).toBe('connected');
  setActiveDaemon({ ...worker, token: 'next' });
  await advance(POLL_MS);
  expect(result.current.state).toBe('connected');
});

it('knows when a remote worker last answered, however long its list was quiet', async () => {
  await boot();
  setActiveDaemon({ id: 'r', kind: 'remote', label: 'Studio', baseUrl: 'https://studio.example', token: 't' });
  recordWorker('r', { items: [], projects: [], bots: {} });
  await advance(3_600_000);
  const lastAnswer = Date.now();
  health.mockRejectedValue(refused);
  await advance(20_000);
  const saved = JSON.parse(localStorage.getItem('mf:worker-sessions')!).workers.r;
  expect(lastAnswer - saved.answeredAt).toBeLessThan(70_000);
  markOffline('r');
  expect(lastAnswer - useWorkerSessions.getState().workers.r!.answeredAt!).toBeLessThan(POLL_MS * 2);
});
