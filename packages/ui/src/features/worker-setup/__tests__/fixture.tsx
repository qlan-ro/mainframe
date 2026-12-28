import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import type { DaemonTarget, WorkerProviderStatus } from '@qlan-ro/mainframe-types';
import { createCloudApi, type CloudProject, type CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { setHostForTesting, type HostBridge } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { useCloudAccount } from '../../cloud/account';
import { refreshCloud } from '../../cloud/workspace';
import { ActiveDaemonProvider, useActiveDaemon } from '../../daemon/active-daemon-context';
import { removeSetup, type WorkerSetup } from '../setups';
import { closeWorkerSetup, openWorkerSetup } from '../view';
import { WorkerSetupHost } from '../WorkerSetupHost';

document.elementFromPoint ??= () => null;

export const LOCAL: DaemonTarget = {
  id: 'local',
  kind: 'local',
  label: 'This Mac',
  baseUrl: 'http://127.0.0.1:39099',
  token: null,
};
export const STUDIO: CloudProject = {
  id: 'studio',
  name: 'Studio',
  membershipId: 'm-studio',
  role: 'owner',
  coordinatorName: null,
  coordinatorRevision: 0,
};
export const nativeError = { code: 'host-unreachable', message: 'The server could not be reached over SSH.' };
const status = (provider: 'claude' | 'codex', change: Partial<WorkerProviderStatus>): WorkerProviderStatus => ({
  provider,
  installed: false,
  version: null,
  account: 'unknown',
  ...change,
});

type Workers = NonNullable<HostBridge['personalWorkers']>;

/** A server reached over SSH: what each command leaves there decides what the next one answers. */
export function fakeServer() {
  const accounts = {
    claude: status('claude', { installed: true, account: 'signed-in' }),
    codex: status('codex', { installed: true, account: 'signed-in' }),
  };
  const worker = { workerId: 'alpha', label: 'Build box', baseUrl: 'http://127.0.0.1:39101' };
  let target = '';
  const workers = {
    checkServer: vi.fn<Workers['checkServer']>(async (login, label, projectWorker) => {
      target = login;
      worker.workerId = projectWorker ?? 'alpha';
      worker.label = label || login;
      return { workerId: worker.workerId, label: worker.label, installed: false };
    }),
    install: vi.fn<Workers['install']>(async () => {}),
    start: vi.fn<Workers['start']>(async () => ({ ...worker, pairingCode: '239814' })),
    startWorkspace: vi.fn<Workers['startWorkspace']>(async () => ({ gatewayPort: 41234 })),
    list: vi.fn<Workers['list']>(async () => [{ ...worker, target }]),
    reconnect: vi.fn<Workers['reconnect']>(async () => worker),
    disconnect: vi.fn<Workers['disconnect']>(async () => {}),
    onDisconnected: vi.fn<Workers['onDisconnected']>(async () => () => {}),
    providers: vi.fn<Workers['providers']>(async () => [accounts.claude, accounts.codex]),
    installProvider: vi.fn<Workers['installProvider']>(async (_, provider) => {
      accounts[provider] = status(provider, { installed: true, account: 'signed-in' });
      return accounts[provider];
    }),
    signIn: vi.fn<Workers['signIn']>(async () => ({ write: vi.fn(), resize: vi.fn(), kill: vi.fn() }) as never),
  } satisfies Workers;
  const host = Object.assign(new FakeHostBridge(), { personalWorkers: workers });
  setHostForTesting(host);
  return { host, workers, accounts };
}

const ok = (data: unknown) => ({ status: 200, body: { data } });
export const refuse = (status: number) => ({ status, body: { code: 'x', error: 'raw detail' } });

/** Mainframe Cloud signed in as an owner. `answer` overrides one path; the rest behaves. */
export function fakeCloud(initial: CloudProject[] = [STUDIO]) {
  const state = { projects: initial as CloudProject[] | undefined, answer: {} as Record<string, () => unknown> };
  const registrations: Record<string, unknown>[] = [];
  const worker = (projectId: string) => ({
    id: 'cloud-worker',
    projectId,
    name: 'Build box',
    publicId: 'public',
    projectWide: false,
    retiredAt: null,
    workspaceId: 'my-space',
    revision: 1,
  });
  const transport = vi.fn<CloudTransport>(async ({ method, path, body }) => {
    if (method === 'POST' && path.endsWith('/workers')) registrations.push(body as Record<string, unknown>);
    const given = state.answer[path]?.();
    if (given) return given as Awaited<ReturnType<CloudTransport>>;
    if (path === '/v1/workspace')
      return state.projects ? ok({ projects: state.projects, projectRevisions: {}, issues: [] }) : refuse(503);
    const [, , , projectId = '', kind, , action] = path.split('/');
    if (action === 'access')
      return ok({ ticket: 'ticket', workspaceId: 'my-space', expiresAt: new Date(Date.now() + 300_000).toISOString() });
    if (kind === 'workers') return ok(worker(projectId));
    return ok(state.projects?.find((p) => p.id === projectId));
  });
  useCloudAccount.setState({
    account: {
      profile: { id: 'u1', name: 'Owner' },
      api: createCloudApi(transport),
      signal: new AbortController().signal,
      transport,
    },
  });
  const sync = async (projects: CloudProject[] | undefined) => {
    state.projects = projects;
    await act(() => refreshCloud());
  };
  return { state, transport, registrations, sync };
}

/** The daemon on the worker: pairs, answers for its health and lists its providers. */
export function fakeNetwork() {
  const network = vi.fn(async (input: string, _init?: RequestInit) => {
    if (input.endsWith('/health')) return Response.json({ status: 'ok' });
    if (input.endsWith('/api/adapters'))
      return Response.json({ data: [{ id: 'claude', name: 'Claude Code', installed: true }] });
    if (input.endsWith('/api/projects')) return Response.json({ success: true, data: [{ id: 'there' }] });
    return Response.json({ success: true, data: { token: 'secret-token', deviceId: 'this-mac' } });
  });
  vi.stubGlobal('fetch', network);
  vi.stubGlobal(
    'WebSocket',
    class {
      readyState = 1;
      close() {}
      send() {}
    },
  );
  return network;
}

/** As App.tsx: a switch remounts everything under the active daemon. */
function Shell() {
  const { target } = useActiveDaemon();
  return (
    <DaemonPortProvider port={39099} key={target.id}>
      <p data-testid="active-worker">{target.label}</p>
      <WorkerSetupHost />
    </DaemonPortProvider>
  );
}

export function renderWizard(options?: { projectId?: string; background?: boolean }) {
  if (getActiveDaemon().id !== 'local') setActiveDaemon(LOCAL);
  render(
    <ActiveDaemonProvider initialTarget={LOCAL}>
      <Shell />
    </ActiveDaemonProvider>,
  );
  act(() => openWorkerSetup(options));
  return userEvent.setup();
}
export type User = ReturnType<typeof renderWizard>;

export const saved = () => JSON.parse(localStorage.getItem('mf:worker-setups') ?? '[]') as WorkerSetup[];

export const reset = () => {
  act(() => {
    closeWorkerSetup();
    saved().forEach((setup) => removeSetup(setup.id));
  });
  useCloudAccount.setState({ account: null });
  setActiveDaemon(LOCAL);
};
export const press = (user: User, name: string | RegExp) => user.click(screen.getByRole('button', { name }));
export const stepState = (step: string) => screen.getByTestId(`worker-setup-step-${step}`).dataset.state;
