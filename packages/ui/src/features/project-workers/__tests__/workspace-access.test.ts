import { afterEach, expect, it, vi } from 'vitest';
import type { CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import type { CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { connectWorkspace, workspaceOrigin } from '../workspace-access';
const worker: CloudWorker = {
  id: 'a',
  publicId: 'studio',
  projectId: 'p',
  workspaceId: 'aB01',
  name: 'Studio',
  retiredAt: null,
  revision: 1,
};
const local = getActiveDaemon();
afterEach(() => {
  setActiveDaemon(local);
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
  const transport: CloudTransport = vi.fn(async ({ path }) => {
    if (path.endsWith('/access'))
      return {
        status: 200,
        body: { data: { ticket: 'current', workspaceId, expiresAt: new Date(Date.now() + 300000).toISOString() } },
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
