import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DaemonMeta, DaemonTarget } from '@qlan-ro/mainframe-types';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { hasAuthFailure, markAuthFailure } from '@/lib/daemon/auth-failure-store';
import { buildLocalTarget } from '@/lib/daemon/local-target';
import { setHostForTesting, resetHostForTesting, type HostBridge } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { ActiveDaemonProvider } from '../active-daemon-context';
import { useDaemonRegistry, daemonTarget } from '../use-daemon-registry';
import { PersonalWorkerDialog } from '../PersonalWorkerDialog';

const started = { workerId: 'alpha', label: 'Studio', baseUrl: 'http://127.0.0.1:39101', pairingCode: '239814' };
const studio: DaemonMeta = { id: 'ssh:alpha', host: 'studio', kind: 'remote', label: 'Old name' };

async function pairAgain(change: Partial<NonNullable<HostBridge['personalWorkers']>> = {}) {
  const host = new FakeHostBridge();
  await host.daemons.upsert(studio);
  const workers: NonNullable<HostBridge['personalWorkers']> = {
    checkServer: async () => ({ workerId: 'alpha', label: 'Studio', installed: true }),
    install: vi.fn(async () => {}),
    start: async () => started,
    startWorkspace: vi.fn(),
    list: async () => [{ ...started, target: 'studio', baseUrl: null }],
    reconnect: async () => ({ ...started, baseUrl: 'http://127.0.0.1:39102' }),
    disconnect: vi.fn(),
    onDisconnected: vi.fn(),
    providers: vi.fn(),
    installProvider: vi.fn(),
    signIn: vi.fn(),
    ...change,
  };
  setHostForTesting(Object.assign(host, { personalWorkers: workers }));
  const fetch = vi.fn(async () =>
    Response.json({ success: true, data: { token: 'test-pairing', deviceId: 'this-mac' } }),
  );
  vi.stubGlobal('fetch', fetch);
  const close = vi.fn();
  function Dialog() {
    return <PersonalWorkerDialog registry={useDaemonRegistry()} repair={studio} close={close} />;
  }
  render(
    <ActiveDaemonProvider>
      <DaemonPortProvider port={39099}>
        <Dialog />
      </DaemonPortProvider>
    </ActiveDaemonProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Pair again' }));
  return { host, workers, fetch, close };
}
afterEach(() => {
  cleanup();
  resetHostForTesting();
  setActiveDaemon(buildLocalTarget(0));
  vi.unstubAllGlobals();
});

it('pairs again while signed out and resolves the new forward after the original port is gone', async () => {
  const { host, workers, close } = await pairAgain();
  await waitFor(() => expect(close).toHaveBeenCalled());
  const [entry] = await host.daemons.list();
  expect(entry).toMatchObject({ id: 'ssh:alpha', label: 'Studio', host: 'studio' });
  expect(JSON.stringify(entry)).not.toMatch(/39101|239814|test-pairing/);
  const resolved = await daemonTarget(entry!.id);
  expect(resolved).toMatchObject({ baseUrl: 'http://127.0.0.1:39102', token: 'test-pairing' });
  workers.reconnect = async () => ({ ...started, workerId: 'unrelated' });
  await expect(daemonTarget(entry!.id)).rejects.toThrow();
});

it('moves the app to the new connection and token when it is using the worker', async () => {
  const inUse: DaemonTarget = {
    id: studio.id,
    kind: 'remote',
    label: 'Old name',
    baseUrl: 'http://127.0.0.1:39100',
    token: 'revoked',
  };
  setActiveDaemon(inUse);
  markAuthFailure(inUse.id);
  const { close } = await pairAgain();
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(getActiveDaemon()).toEqual({ ...inUse, baseUrl: started.baseUrl, token: 'test-pairing' });
  expect(hasAuthFailure(inUse.id)).toBe(false);
});

it.each([
  ['SSH fails', new Error('confidential response'), /Check your SSH login/],
  ['the server is another worker now', undefined, /The worker changed/],
])('changes nothing when %s', async (_name, failure, message) => {
  const { host, workers, fetch, close } = await pairAgain({
    checkServer: async () => {
      if (failure) throw failure;
      return { workerId: 'other', label: 'Studio', installed: true };
    },
  });
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(message);
  expect(alert).not.toHaveTextContent('confidential response');
  expect(await host.daemons.list()).toEqual([studio]);
  expect(workers.install).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});
