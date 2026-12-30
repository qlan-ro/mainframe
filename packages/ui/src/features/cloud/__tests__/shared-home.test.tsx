/** Opening a shared project never puts its private home on another project's worker. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { resetProjectsStore } from '@/store/projects';
import { createMockCloudApi, memberProject, oliviaMember } from '../../cloud-team/__tests__/fixtures';
import { connectWorkspace } from '../../project-workers/workspace-access';
import { setDefaultWorker, usePlacement, readPlacement } from '../../projects/placement/placement-store';
import type { Account } from '../account';
import { openSharedHome } from '../shared-home';
import { bindLocalProject, boundProject } from '../workspace';

const remote = (id: string): DaemonTarget => ({
  id,
  kind: 'remote',
  label: 'Studio',
  baseUrl: `https://${id}.example`,
  token: 't',
});
const MAC: DaemonTarget = { id: 'local', kind: 'local', label: 'This Mac', baseUrl: 'http://127.0.0.1:1', token: null };
const TARGETS: Record<string, DaemonTarget> = { local: MAC, studio: remote('studio') };
vi.mock('@/features/daemon/use-daemon-registry', () => ({
  peekRemoteDaemons: () => [{ id: 'studio', label: 'Studio' }],
  daemonTarget: async (id: string) => TARGETS[id],
}));

const atlas = { ...memberProject, id: 'proj-atlas', name: 'Atlas', membershipId: 'mem-olivia-atlas' };
const net = { offline: '', created: [] as string[], projects: [] as { id: string }[] };

function signIn(): Account {
  const api = createMockCloudApi({ project: vi.fn(async (id: string) => (id === atlas.id ? atlas : memberProject)) });
  const ticket = { ticket: 't', workspaceId: 'ws', expiresAt: '2999-01-01T00:00:00Z' };
  const transport = vi.fn(async () => ({ status: 200, body: { data: ticket } }));
  return { api, profile: oliviaMember, signal: new AbortController().signal, transport };
}

/** Olivia opens the worker of `projectId`, which that project's owner runs. */
function enterWorker(account: Account, projectId: string) {
  const worker = { id: 'w', projectId, name: 'Build', publicId: 'p', projectWide: true, workspaceId: 'ws' };
  return connectWorkspace({ ...worker, retiredAt: null, revision: 1 }, account, async (t) => setActiveDaemon(t));
}

const to = {
  port: 1,
  switchToWorker: async (id: string) => setActiveDaemon(TARGETS[id]!),
};

beforeEach(() => {
  localStorage.clear();
  usePlacement.setState(readPlacement(), true);
  resetProjectsStore();
  Object.assign(net, { offline: '', created: [], projects: [] });
  vi.stubEnv('VITE_MAINFRAME_WORKER_DOMAIN', 'workers.example');
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === net.offline) throw new TypeError('Failed to fetch');
    if (pathname === '/health') return Response.json({ status: 'ok' });
    if (pathname === '/api/projects/named') {
      net.created.push(`${JSON.parse(String(init?.body)).name} on ${hostname}`);
      return Response.json({ success: true, data: { id: 'made' } });
    }
    return Response.json({ success: true, data: net.projects });
  });
});
afterEach(() => {
  setActiveDaemon(MAC);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('goes to the person’s own worker first when another project’s worker is open', async () => {
  const account = signIn();
  await enterWorker(account, memberProject.id);
  expect(await openSharedHome(account, atlas, to)).toBe('made');
  expect(net.created).toEqual(['Atlas on 127.0.0.1']);
  expect(getActiveDaemon().id).toBe('local');
  expect(boundProject(account, atlas, 'local')).toBe('made');
  expect(boundProject(account, atlas, 'workspace:ws')).toBeNull();
});

it('returns to the worker that has the project already, before the default one', async () => {
  const account = signIn();
  bindLocalProject(account, atlas, 'atlas-here', 'studio');
  net.projects = [{ id: 'atlas-here' }];
  await enterWorker(account, memberProject.id);
  expect(await openSharedHome(account, atlas, to)).toBe('atlas-here');
  expect(getActiveDaemon().id).toBe('studio');
  expect(net.created).toEqual([]);
});

it('gives back the projects a person had before they left and joined again', async () => {
  const account = signIn();
  const before = { ...atlas, membershipId: 'mem-olivia-before' };
  bindLocalProject(account, before, 'atlas-before');
  bindLocalProject(account, before, 'atlas-studio', 'studio');
  net.projects = [{ id: 'atlas-before' }];
  expect(await openSharedHome(account, atlas, to)).toBe('atlas-before');
  expect(boundProject(account, atlas)).toBe('atlas-before');
  expect(boundProject(account, atlas, 'studio')).toBe('atlas-studio');
  expect(net.created).toEqual([]);
});

it('stays and creates nothing when that worker can’t be reached, and says which one', async () => {
  const account = signIn();
  setDefaultWorker('studio');
  net.offline = 'studio.example';
  await enterWorker(account, memberProject.id);
  await expect(openSharedHome(account, atlas, to)).rejects.toThrow('Studio is offline or unreachable.');
  expect(getActiveDaemon().id).toBe('workspace:ws');
  expect(net.created).toEqual([]);
});

it('stays on the project’s own worker', async () => {
  const account = signIn();
  await enterWorker(account, atlas.id);
  expect(await openSharedHome(account, atlas, to)).toBe('made');
  expect(getActiveDaemon().id).toBe('workspace:ws');
  expect(net.created).toEqual(['Atlas on 7773.workers.example']);
});
