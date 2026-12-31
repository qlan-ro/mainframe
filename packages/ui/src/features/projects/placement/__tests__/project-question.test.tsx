/** "Which project on … is this?" always leaves a way to open the project. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { createMockCloudApi, memberProject, oliviaMember } from '@/features/cloud-team/__tests__/fixtures';
import { useCloudAccount, type Account } from '@/features/cloud/account';
import { bindLocalProject, boundProject } from '@/features/cloud/workspace';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { createOnWorker, openHome } from '../open-placed';
import { originKey, readPlacement, usePlacement } from '../placement-store';
import { WorkerProjectDialog } from '../WorkerProjectDialog';

const MAC: DaemonTarget = { id: 'local', kind: 'local', label: 'This Mac', baseUrl: 'http://127.0.0.1:1', token: null };
vi.mock('@/features/daemon/use-daemon-registry', () => ({
  peekRemoteDaemons: () => [{ id: 'studio', label: 'Studio' }],
  daemonTarget: async (id: string) => (id === 'local' ? MAC : undefined),
}));
vi.mock('@/lib/session-nav', () => ({ openSessionOn: vi.fn(async () => true) }));

const mac = { projects: [] as { id: string; name: string; path: string }[], created: [] as string[], refuse: false };
const from = (id: string) =>
  setActiveDaemon({ id, kind: 'remote', label: 'Studio', baseUrl: 'https://studio.example', token: 't' });

function answer(path: string, body?: BodyInit | null) {
  if (path === '/api/projects') return mac.projects;
  if (path === '/api/projects/named') {
    mac.created.push(JSON.parse(String(body)).name);
    return { id: 'made' };
  }
  if (path.endsWith('/bots') && body) return { id: 'finch', name: JSON.parse(String(body)).name };
  if (path.endsWith('/bots')) return { bots: [{ id: 'coordinator', coordinator: true, adapterId: 'claude' }] };
  if (path.endsWith('/conversation')) return { id: 'home' };
  return { id: 'home', projectId: mac.created.length ? 'made' : 'on-mac', totalTokensInput: 0 };
}

function open() {
  render(<WorkerProjectDialog />);
  const openHere = vi.fn(async () => undefined);
  const switchToWorker = async () => setActiveDaemon(MAC);
  const opened = openHome({ projectId: 'p', originName: 'Northwind', openHere, switchToWorker });
  return { openHere, opened };
}

function joined(workerId: string) {
  const signal = new AbortController().signal;
  const account: Account = { api: createMockCloudApi(), profile: oliviaMember, signal, transport: vi.fn() };
  useCloudAccount.setState({ account });
  bindLocalProject(account, memberProject, 'p', workerId);
  return account;
}

beforeEach(() => {
  localStorage.clear();
  usePlacement.setState(readPlacement(), true);
  Object.assign(mac, { projects: [], created: [], refuse: false });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const { pathname } = new URL(url);
    if (mac.refuse && init?.method === 'POST') return Response.json({ error: 'Disk is full.' }, { status: 500 });
    return Response.json({ success: true, data: answer(pathname, init?.body) });
  });
});
afterEach(() => {
  useCloudAccount.setState({ account: null });
  setActiveDaemon(MAC);
  vi.unstubAllGlobals();
});

it('runs the coordinator on the open server when the person says so, and doesn’t ask again', async () => {
  from('studio');
  const first = open();
  expect(await screen.findByText('This Mac has no projects yet.')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Run it on Studio' }));
  await first.opened;
  expect(first.openHere).toHaveBeenCalledOnce();
  expect(mac.created).toEqual([]);
  const again = open();
  await again.opened;
  expect(again.openHere).toHaveBeenCalledOnce();
});

it('makes the project on a worker without any for a new bot, and creates the bot in it', async () => {
  from('studio');
  render(<WorkerProjectDialog />);
  const origin = { workerId: 'studio', projectId: 'p' };
  const input = { name: 'Finch', instructions: '', adapterId: 'claude' };
  const created = createOnWorker('local', origin, 'Northwind', input);
  expect(await screen.findByText('This Mac has no projects yet.')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Create it on this Mac' }));
  await created;
  expect(mac.created).toEqual(['Northwind']);
  expect(usePlacement.getState().remoteBots[originKey(origin)]).toEqual([
    { workerId: 'local', projectId: 'made', botId: 'finch', name: 'Finch' },
  ]);
  expect(getActiveDaemon().id).toBe('studio');
});

it('opens nothing when the person cancels', async () => {
  from('studio');
  const { openHere, opened } = open();
  await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  await opened;
  expect(openHere).not.toHaveBeenCalled();
  expect(getActiveDaemon().id).toBe('studio');
});

it('from a shared project worker, makes the project on the person’s own worker as another copy of the shared one', async () => {
  from('workspace:w');
  const account = joined('workspace:w');
  mac.refuse = true;
  const { openHere, opened } = open();
  expect(screen.queryByRole('button', { name: /Run it on/ })).toBeNull();
  const create = await screen.findByRole('button', { name: 'Create it on this Mac' });
  await userEvent.click(create);
  expect(await screen.findByText('Disk is full.')).toBeVisible();
  mac.refuse = false;
  await userEvent.click(create);
  await opened;
  expect(mac.created).toEqual(['Northwind']);
  expect(getActiveDaemon().id).toBe('local');
  expect(boundProject(account, memberProject, 'local')).toBe('made');
  expect(openHere).not.toHaveBeenCalled();
});

it('doesn’t ask which project it is when both are copies of the same shared project', async () => {
  from('workspace:w');
  const account = joined('workspace:w');
  bindLocalProject(account, memberProject, 'on-mac', 'local');
  mac.projects = [{ id: 'on-mac', name: 'Northwind', path: '/nw' }];
  const { opened } = open();
  await opened;
  await waitFor(() => expect(getActiveDaemon().id).toBe('local'));
  expect(screen.queryByTestId('placement-project-dialog')).toBeNull();
  expect(mac.created).toEqual([]);
});
