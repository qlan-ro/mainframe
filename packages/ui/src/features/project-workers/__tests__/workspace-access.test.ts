import { afterEach, expect, it, vi } from 'vitest';
import type { CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import type { CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { createShelf } from '@/lib/unsent-shelf';
import { useLayoutStore } from '@/store/layout';
import { connectWorkspace, workspaceOrigin } from '../workspace-access';
const worker: CloudWorker = {
  id: 'a',
  projectWide: false,
  publicId: 'studio',
  projectId: 'p',
  workspaceId: 'aB01',
  name: 'Studio',
  retiredAt: null,
  revision: 1,
};
type Outage = 'offline' | 'unavailable' | 'hung';
type Rig = ReturnType<typeof rig>;
const local = getActiveDaemon();
afterEach(() => {
  setActiveDaemon(local);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
function rig() {
  vi.useFakeTimers();
  vi.stubEnv('VITE_MAINFRAME_WORKER_DOMAIN', 'workers.example');
  const stop = new AbortController();
  let workspaceId = worker.workspaceId;
  let granted = true;
  let outage: Outage | undefined;
  let refusal: number | undefined;
  let issued = 0;
  const transport: CloudTransport = vi.fn(async ({ path }) => {
    if (outage && !path.endsWith('/release')) {
      if (outage === 'offline') throw new TypeError('Failed to fetch');
      if (outage === 'hung') return new Promise<never>(() => undefined);
      return { status: 503, body: { error: 'Unavailable', code: 'unavailable' } };
    }
    if (path.endsWith('/access') && refusal) return { status: refusal, body: { error: 'raw detail', code: 'x' } };
    if (path.endsWith('/access'))
      return {
        status: 200,
        body: {
          data: { ticket: `ticket-${++issued}`, workspaceId, expiresAt: new Date(Date.now() + 300000).toISOString() },
        },
      };
    if (path.endsWith('/release')) return { status: 200, body: { data: null } };
    return granted
      ? { status: 200, body: { data: worker } }
      : { status: 404, body: { error: 'No access', code: 'worker_not_found' } };
  });
  const health = vi.fn(async () => new Response(JSON.stringify({ status: 'ok' })));
  vi.stubGlobal('fetch', health);
  const connect = () => connectWorkspace(worker, { transport, signal: stop.signal }, async (t) => setActiveDaemon(t));
  return {
    connect,
    health,
    stop,
    revoke() {
      granted = false;
    },
    mismatch() {
      workspaceId = 'other';
    },
    fail(mode?: Outage) {
      outage = mode;
    },
    refuse(status: number) {
      refusal = status;
    },
    /** What Cloud was told about tickets, in order. */
    tickets: () =>
      vi
        .mocked(transport)
        .mock.calls.filter(([r]) => /\/access(\/release)?$/.test(r.path))
        .map(([r]) => r.body),
    renewals: () => vi.mocked(transport).mock.calls.filter(([r]) => r.path.endsWith('/access')).length,
  };
}

it('contacts only the assigned workspace and returns to the source if access ends', async () => {
  const test = rig();
  await test.connect();
  expect(getActiveDaemon().baseUrl).toBe('https://61423031.workers.example');
  expect(getActiveDaemon().label).toBe('Studio');
  test.revoke();
  await vi.advanceTimersByTimeAsync(16000);
  expect(getActiveDaemon()).toEqual(local);
});

/** The workers whose sessions still have a terminal. */
const terminalWorkers = () =>
  [...useLayoutStore.getState().sessions.values()].flatMap(({ run }) =>
    (run?.panes ?? []).flatMap((pane) => pane.tabs.map((tab) => tab.daemonId)),
  );
const openTerminalOn = (daemonId: string) =>
  useLayoutStore
    .getState()
    .addSessionTab(`on ${daemonId}`, { id: `t-${daemonId}`, kind: 'terminal', title: 'Terminal', daemonId });

const halfWritten = createShelf<string>();
it.each<[what: string, (test: Rig) => void, kept: boolean]>([
  ['a visit that ran out while Cloud was away', (test) => test.fail('offline'), true],
  ['an expired sign-in', (test) => test.stop.abort(), true],
  ['a grant that was taken away', (test) => test.revoke(), false],
])('after %s, says so and drops what was written and runs there only if access is over', async (_what, end, kept) => {
  const notice = vi.spyOn(mfToast, 'info').mockReturnValue();
  const test = rig();
  await test.connect();
  halfWritten.keep('workspace:aB01', 'chat', 'half a thought');
  useLayoutStore.setState({ sessions: new Map() });
  openTerminalOn('local');
  openTerminalOn('workspace:aB01');
  end(test);
  await vi.advanceTimersByTimeAsync(300000);
  expect(getActiveDaemon()).toEqual(local);
  expect(halfWritten.take('workspace:aB01', 'chat')).toBe(kept ? 'half a thought' : undefined);
  expect(terminalWorkers()).toEqual(kept ? ['local', 'workspace:aB01'] : ['local']);
  expect(notice.mock.calls.map(([title]) => title)).toEqual(kept ? [] : ['You no longer have access to Studio']);
});

it('does not send a ticket to a different workspace or an untrusted address', async () => {
  const test = rig();
  test.mismatch();
  await expect(test.connect()).rejects.toThrow();
  expect(test.health).not.toHaveBeenCalled();
  vi.stubEnv('VITE_MAINFRAME_WORKER_DOMAIN', 'bad/elsewhere');
  expect(() => workspaceOrigin('abc')).toThrow();
  expect(getActiveDaemon()).toEqual(local);
});

it('discards the active workspace on sign-out without disturbing personal pairings', async () => {
  const test = rig();
  await test.connect();
  test.stop.abort();
  expect(getActiveDaemon()).toEqual(local);
});

it.each<Outage>(['offline', 'unavailable', 'hung'])(
  'stays on the workspace while Cloud is %s and the ticket is valid, then leaves at expiry',
  async (mode) => {
    const test = rig();
    await test.connect();
    const workspace = getActiveDaemon();
    test.fail(mode);
    await vi.advanceTimersByTimeAsync(290000);
    expect(getActiveDaemon()).toBe(workspace);
    await vi.advanceTimersByTimeAsync(10000);
    expect(getActiveDaemon()).toEqual(local);
  },
);

it('recovers from a brief outage and keeps renewing the ticket', async () => {
  const test = rig();
  await test.connect();
  const id = getActiveDaemon().id;
  test.fail('unavailable');
  await vi.advanceTimersByTimeAsync(30000);
  test.fail();
  await vi.advanceTimersByTimeAsync(600000);
  expect(getActiveDaemon().id).toBe(id);
  expect(test.renewals()).toBeGreaterThan(2);
});

it('tells Cloud a renewal from a sign-out, so only the sign-out ends open connections', async () => {
  const test = rig();
  await test.connect();
  await vi.advanceTimersByTimeAsync(260000);
  expect(getActiveDaemon().token).toBe('ticket-2');
  test.stop.abort();
  expect(test.tickets()).toEqual([
    {},
    { renews: 'ticket-1' },
    { ticket: 'ticket-1', renewed: true },
    { ticket: 'ticket-2' },
  ]);
});

it('leaves when renewed access names another workspace', async () => {
  const test = rig();
  await test.connect();
  test.mismatch();
  await vi.advanceTimersByTimeAsync(260000);
  expect(getActiveDaemon()).toEqual(local);
});

it.each([
  ['a revoked grant', (t: Rig) => t.refuse(403), /no longer have access/],
  ['a retired worker', (t: Rig) => t.refuse(404), /worker changed/],
  ['a worker that moved to another workspace', (t: Rig) => t.mismatch(), /worker changed/],
  [
    'the worker refusing the ticket',
    (t: Rig) => t.health.mockResolvedValue(new Response(null, { status: 403 })),
    /worker changed/,
  ],
  ['Cloud being offline', (t: Rig) => t.fail('offline'), /Couldn’t reach/],
  [
    'an unhealthy worker',
    (t: Rig) => t.health.mockResolvedValue(new Response(null, { status: 503 })),
    /Couldn’t reach.*Check your connection.*ask the project’s owner whether your workspace has been started/,
  ],
])('explains %s without raw service text and stays on the personal workspace', async (_name, setup, message) => {
  const test = rig();
  setup(test);
  const failure = await test.connect().catch((error: Error) => error.message);
  expect(failure).toMatch(message);
  expect(failure).not.toMatch(/raw detail|Failed to fetch/);
  expect(getActiveDaemon()).toEqual(local);
});
