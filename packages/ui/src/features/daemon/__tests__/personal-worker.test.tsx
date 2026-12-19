import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { setHostForTesting, resetHostForTesting, type HostBridge } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { ActiveDaemonProvider } from '../active-daemon-context';
import { useDaemonRegistry, daemonTarget } from '../use-daemon-registry';
import { PersonalWorkerDialog } from '../PersonalWorkerDialog';

const setup = { workerId: 'alpha', label: 'Studio', baseUrl: 'http://127.0.0.1:39101', pairingCode: '239814' };
function fixture(fail = false, onPaired = vi.fn()) {
  const initial = new FakeHostBridge();
  const workers: NonNullable<HostBridge['personalWorkers']> = {
    setup: async () => {
      if (fail) throw new Error('confidential response');
      return setup;
    },
    list: async () => [{ ...setup, target: 'studio', baseUrl: null }],
    reconnect: async () => ({ ...setup, baseUrl: 'http://127.0.0.1:39102' }),
    disconnect: vi.fn(),
    onDisconnected: vi.fn(),
    providers: vi.fn(),
    installProvider: vi.fn(),
    signIn: vi.fn(),
  };
  setHostForTesting(Object.assign(initial, { personalWorkers: workers }));
  const fetch = vi.fn(async () =>
    Response.json({ success: true, data: { token: 'test-pairing', deviceId: 'this-mac' } }),
  );
  vi.stubGlobal('fetch', fetch);
  function Setup() {
    const registry = useDaemonRegistry();
    return <PersonalWorkerDialog registry={registry} close={() => {}} pairByUrl={() => {}} onPaired={onPaired} />;
  }
  render(
    <ActiveDaemonProvider>
      <DaemonPortProvider port={39099}>
        <Setup />
      </DaemonPortProvider>
    </ActiveDaemonProvider>,
  );
  fireEvent.change(screen.getByLabelText('SSH login'), { target: { value: 'studio' } });
  fireEvent.click(screen.getByRole('button', { name: 'Install and connect' }));
  return { initial, workers, fetch, onPaired };
}
afterEach(() => {
  cleanup();
  resetHostForTesting();
  vi.unstubAllGlobals();
});

it('pairs while signed out and resolves the new forward after the original port is gone', async () => {
  const { initial, workers, onPaired } = fixture();
  await waitFor(async () => expect(await initial.daemons.list()).toHaveLength(1));
  const [entry] = await initial.daemons.list();
  await waitFor(() => expect(onPaired).toHaveBeenCalledWith(entry!.id));
  expect(entry).toMatchObject({ label: 'Studio', host: 'studio' });
  expect(JSON.stringify(entry)).not.toMatch(/39101|239814|test-pairing/);
  const resolved = await daemonTarget(entry!.id);
  expect(resolved).toMatchObject({ baseUrl: 'http://127.0.0.1:39102', token: 'test-pairing' });
  workers.reconnect = async () => ({ ...setup, workerId: 'unrelated' });
  await expect(daemonTarget(entry!.id)).rejects.toThrow();
});

it('stays unpaired if SSH setup fails and hides unexpected process errors', async () => {
  const { initial, fetch, onPaired } = fixture(true);
  await screen.findByRole('alert');
  expect(screen.getByRole('alert')).not.toHaveTextContent('confidential response');
  expect(await initial.daemons.list()).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
  expect(onPaired).not.toHaveBeenCalled();
});
