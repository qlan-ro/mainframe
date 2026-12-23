/** The account page on the real registry, active-daemon singleton and socket client. Only the network and the host are fakes. */
import { beforeEach, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import type { DaemonMeta, DaemonTarget } from '@qlan-ro/mainframe-types';
import { ConnectionStatusProvider } from '@/app/ConnectionStatusContext';
import type { ConnectionState } from '@/app/useConnectionState';
import { SidebarProvider } from '@/components/ui/sidebar';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { clearAuthFailure } from '@/lib/daemon/auth-failure-store';
import { daemonWs } from '@/lib/daemon/ws-client';
import { setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { AccountButton } from '@/features/daemon/AccountButton';
import { ActiveDaemonProvider, useActiveDaemon } from '@/features/daemon/active-daemon-context';
import { WorkerHost } from '@/features/daemon/WorkerHost';
import { closeWorkerSetup } from '@/features/worker-setup/view';
import { WorkerSetupHost } from '@/features/worker-setup/WorkerSetupHost';
import { SettingsWorker } from '../../../SettingsWorker';
import { AccountPane } from '../AccountPane';

vi.mock('@/features/sessions/new-thread/use-open-new-thread-draft', () => ({ useOpenNewThreadDraft: () => vi.fn() }));

export const OLD_TOKEN = 'old-token';
export const NEW_TOKEN = 'new-token';
export const LOCAL: DaemonTarget = {
  id: 'local',
  kind: 'local',
  label: 'This Mac',
  baseUrl: 'http://127.0.0.1:31415',
  token: null,
};
// No scheme: an entry saved before the scheme was recorded.
export const STUDIO: DaemonMeta = { id: 'studio', kind: 'remote', label: 'Studio Mac', host: 'studio.example.com' };
export const QA: DaemonMeta = { id: 'qa', kind: 'remote', label: 'QA daemon', host: '127.0.0.1:31500', scheme: 'http' };
export const LAN: DaemonMeta = {
  id: 'lan',
  kind: 'remote',
  label: 'LAN box',
  host: '192.168.1.10:31415',
  scheme: 'http',
};
export const REMOTES = [STUDIO, QA, LAN];

export class FakeSocket {
  static opened: FakeSocket[] = [];
  readyState = 1;
  close = vi.fn();
  constructor(readonly url: string) {
    FakeSocket.opened.push(this);
  }
}
export const network = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
vi.stubGlobal('WebSocket', FakeSocket);
vi.stubGlobal('fetch', network);
// input-otp polls this from a timer and jsdom lacks it.
document.elementFromPoint ??= () => null;

export let host: FakeHostBridge;

beforeEach(async () => {
  closeWorkerSetup();
  daemonWs.disconnect();
  FakeSocket.opened = [];
  localStorage.clear();
  host = new FakeHostBridge();
  setHostForTesting(host);
  for (const remote of REMOTES) {
    await host.daemons.upsert(remote);
    await host.daemons.setToken(remote.id, OLD_TOKEN);
    clearAuthFailure(remote.id);
  }
  setActiveDaemon(LOCAL);
  network.mockReset().mockImplementation(async (url) => {
    if (url.endsWith('/api/relay/trusted')) return Response.json({ success: true, data: [] });
    return Response.json(
      url.endsWith('/health') ? { version: '1.2.3' } : { success: true, data: { token: NEW_TOKEN, deviceId: 'd1' } },
    );
  });
});

/** As App.tsx: the port follows the active daemon and a switch remounts the shell. */
export function Shell({ connection }: { connection: ConnectionState }) {
  const { target } = useActiveDaemon();
  return (
    <DaemonPortProvider port={Number(new URL(target.baseUrl).port) || 443}>
      <ConnectionStatusProvider value={{ state: connection, daemonStatus: 'ok' }}>
        <SidebarProvider key={target.id}>
          <WorkerHost />
          <AccountButton selected={false} />
          <SettingsWorker />
          <AccountPane />
          <WorkerSetupHost />
        </SidebarProvider>
      </ConnectionStatusProvider>
    </DaemonPortProvider>
  );
}
export const app = (connection: ConnectionState = 'connected') => (
  <ActiveDaemonProvider>
    <Shell connection={connection} />
  </ActiveDaemonProvider>
);

export const choose = async (select: string, option: string) => {
  fireEvent.keyDown(await screen.findByTestId(select), { key: 'Enter' });
  const choice = await screen.findByRole('option', { name: option });
  await act(async () => {
    fireEvent.click(choice);
  });
};

/** Clicks, then lets the fake host and network answer. */
export const click = async (testId: string) => {
  const element = await screen.findByTestId(testId);
  await act(async () => {
    fireEvent.click(element);
  });
};
export const type = async (testId: string, value: string) =>
  fireEvent.change(await screen.findByTestId(testId), { target: { value } });
export const openMenu = async (id: string) =>
  fireEvent.keyDown(await screen.findByTestId(`worker-row-${id}-menu`), { key: 'Enter' });
export const pick = async (id: string, action: string) => {
  await openMenu(id);
  await click(`worker-row-${id}-${action}`);
};
