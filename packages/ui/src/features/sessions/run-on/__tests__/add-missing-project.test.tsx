/** A draft that arrives on a worker without its project: the project can be added there, by folder or by cloning. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DaemonTarget, Project, ProjectClone } from '@qlan-ro/mainframe-types';
import { ActiveDaemonProvider } from '@/features/daemon/active-daemon-context';
import type { Account } from '@/features/cloud/account';
import { useCloudAccount } from '@/features/cloud/account';
import { bindLocalProject } from '@/features/cloud/workspace';
import { useDaemonRegistry } from '@/features/daemon/use-daemon-registry';
import { useDirectoryPicker } from '@/features/files/use-directory-picker';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { mfToast } from '@/lib/toast';
import { useProjectsStore } from '@/store/projects';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { clearDraftConfig, setDraftConfig } from '../../runtime/draft-config';
import { RunOnPanel } from '../RunOnPanel';
import { useRunOnStore } from '../run-on-handoff';
import { confirmWorkerBinding, getWorkerBinding } from '../worker-bindings';

vi.mock('../../new-thread/draft-carry', () => ({
  holdDraftOpen: vi.fn(),
  useCarriedThread: () => true,
  isCarriedDraft: () => true,
  returnToDaemonDraft: vi.fn(),
  leaveDaemonDraft: vi.fn(),
}));
vi.mock('../../new-thread/use-select-draft-project', () => ({
  useSelectDraftProject: () => (projectId: string) => setDraftConfig(THREAD, { projectId, adapterId: 'claude' }),
}));
// Links the project to its Cloud project, which needs a signed-in account.
vi.mock('../../../project-workers/workspace-project', () => ({ bindWorkspaceProject: vi.fn() }));

const THREAD = '__LOCALID_1';
const LOCAL: DaemonTarget = {
  id: 'local',
  kind: 'local',
  label: 'This Mac',
  baseUrl: 'http://127.0.0.1:4100',
  token: null,
};
const STUDIO: DaemonTarget = {
  ...LOCAL,
  id: 'studio',
  kind: 'remote',
  label: 'Studio',
  baseUrl: 'https://studio.test',
};
const TEAM: DaemonTarget = { ...STUDIO, id: 'workspace:team', label: 'Team server' };
const DOCS = { id: 'docs', name: 'Docs', path: '/srv/home/sam/Projects/docs' } as Project;
const ADDED = { id: 'new', name: 'Storefront', path: '/srv/home/sam/storefront' } as Project;

/** The shared project, joined on that worker without its code. */
const EMPTY = { ...ADDED, id: 'joined', kind: 'named', path: '/srv/mainframe/storefront' } as Project;
const REPO = { isGitRepo: true, branch: 'main', commit: 'a1b2c3d', ahead: 0, behind: 0, uncommitted: 0 };

let listed: Project[];
/** The linked folders of `EMPTY`. */
let folders: string[];
let clone: ProjectClone;
/** Every change asked of the worker, as `METHOD path body`. */
let changes: [string, Record<string, unknown>][];

function answer(method: string, url: URL, body: Record<string, unknown>): unknown {
  if (url.pathname === '/api/projects/p1/clone-source' && url.origin === LOCAL.baseUrl)
    return { remote: { name: 'origin', url: 'https://git.test/northwind/storefront.git' }, reason: null };
  if (method !== 'GET') changes.push([`${method} ${url.pathname.replace(/clones\/[^/]+/, 'clones/:id')}`, body]);
  if (url.pathname === '/api/projects/joined/folders') {
    if (method === 'PUT') setFolder((body.folders as string[])[0]!);
    return folders;
  }
  if (url.pathname === '/api/projects' && method === 'POST') {
    if (body.path === '/bare') throw new Error('path must be a folder');
    listed = [DOCS, ADDED];
    return ADDED;
  }
  if (url.pathname === '/api/projects') return listed;
  if (url.pathname.startsWith('/api/projects/clones')) return clone;
  return { isGitRepo: false, branch: null, commit: null, ahead: 0, behind: 0, uncommitted: 0 };
}

function setFolder(path: string) {
  folders = [path];
  listed = [DOCS, { ...EMPTY, path }];
}

/** What knows this Mac's port, in the window around the draft. */
function Registry() {
  useDaemonRegistry();
  return null;
}

function arriveOn(worker: DaemonTarget) {
  setActiveDaemon(LOCAL);
  const tree = (port: number) => (
    <ActiveDaemonProvider>
      <DaemonPortProvider port={port}>
        <Registry />
        <RunOnPanel threadId={THREAD} />
      </DaemonPortProvider>
    </ActiveDaemonProvider>
  );
  const { rerender } = render(tree(4100));
  act(() => {
    setActiveDaemon(worker);
    useRunOnStore.setState({
      handoff: {
        workerId: worker.id,
        origin: {
          worker: LOCAL,
          setup: { projectId: 'p1', adapterId: 'claude' },
          project: { id: 'p1', name: 'Storefront', path: '/Users/sam/Projects/storefront', checkout: REPO },
        },
      },
    });
  });
  rerender(tree(443));
}
const boundOn = (workerId: string) => getWorkerBinding({ originWorkerId: 'local', originProjectId: 'p1', workerId });
const press = async (testId: string) => fireEvent.click(await screen.findByTestId(testId));

beforeEach(() => {
  localStorage.clear();
  setHostForTesting(new FakeHostBridge());
  listed = [DOCS];
  folders = [];
  changes = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const body = init.body ? JSON.parse(init.body as string) : {};
    try {
      return Response.json({ success: true, data: answer(init.method ?? 'GET', new URL(url), body) });
    } catch (error) {
      return Response.json({ success: false, error: (error as Error).message }, { status: 400 });
    }
  });
  useProjectsStore.setState({ projects: [], listed: false });
});
afterEach(() => {
  clearDraftConfig(THREAD);
  useRunOnStore.setState({ handoff: null });
  useCloudAccount.setState({ account: null });
  setActiveDaemon(LOCAL);
  resetHostForTesting();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([STUDIO, TEAM])('adds a folder picked on $label under the project’s own name and uses it', async (worker) => {
  arriveOn(worker);
  await screen.findByTestId('run-on-project-docs');
  await press('run-on-add-folder');
  act(() => useDirectoryPicker.getState().resolve(ADDED.path));
  await waitFor(() => expect(boundOn(worker.id)).toBe('new'));
  expect(changes).toEqual([['POST /api/projects', { path: ADDED.path, name: 'Storefront' }]]);
  expect(await screen.findByTestId('run-on-accept-checkout')).toBeInTheDocument();
});

it('says why a folder can’t be added, and keeps asking', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const said = vi.spyOn(mfToast, 'error').mockReturnValue();
  arriveOn(STUDIO);
  await press('run-on-add-folder');
  act(() => useDirectoryPicker.getState().resolve('/bare'));
  await waitFor(() =>
    expect(said).toHaveBeenCalledExactlyOnceWith('Failed to add project', { description: 'path must be a folder' }),
  );
  expect(boundOn('studio')).toBeUndefined();
  expect(screen.getByTestId('run-on-add-folder')).toBeEnabled();
});

it('clones the origin’s repository there, says why it can’t, and uses it once it can', async () => {
  arriveOn(STUDIO);
  const base = { id: 'c', url: '', folder: '' };
  clone = { ...base, status: 'failed', failure: { reason: 'noAccess', message: 'Sign in to Git on that worker.' } };
  await press('run-on-clone');
  await waitFor(() =>
    expect(screen.getByTestId('run-on-clone-url')).toHaveValue('https://git.test/northwind/storefront.git'),
  );
  expect(screen.getByTestId('run-on-clone-folder')).toHaveValue('~/storefront');
  await press('run-on-clone-start');
  expect(await screen.findByRole('alert')).toHaveTextContent('Sign in to Git on that worker.');
  expect(boundOn('studio')).toBeUndefined();

  fireEvent.change(screen.getByTestId('run-on-clone-url'), { target: { value: 'git@git.test:shop/web.git' } });
  expect(screen.getByTestId('run-on-clone-folder')).toHaveValue('~/web');
  clone = { ...base, status: 'done', projectId: 'new' };
  listed = [DOCS, ADDED];
  await press('run-on-clone-start');
  await waitFor(() => expect(boundOn('studio')).toBe('new'));
  expect(changes.map(([request, { url, folder, name }]) => [request, url, folder, name])).toEqual([
    ['POST /api/projects/clones', 'https://git.test/northwind/storefront.git', '~/storefront', 'Storefront'],
    ['POST /api/projects/clones', 'git@git.test:shop/web.git', '~/web', 'Storefront'],
  ]);
});

it('cancels a clone under way and goes back to the choice', async () => {
  arriveOn(STUDIO);
  clone = { id: 'c', url: '', folder: '', status: 'running', progress: { phase: 'receiving', percent: 42 } };
  await press('run-on-clone');
  await waitFor(() => expect(screen.getByTestId('run-on-clone-url')).not.toHaveValue(''));
  await press('run-on-clone-start');
  expect(await screen.findByText(/Receiving files… 42%/)).toBeInTheDocument();
  await press('run-on-clone-cancel');
  await waitFor(() => expect(changes[changes.length - 1]?.[0]).toBe('POST /api/projects/clones/:id/cancel'));
  await waitFor(() => expect(screen.getByTestId('run-on-clone-start')).toBeEnabled());
  await press('run-on-clone-cancel');
  expect(await screen.findByTestId('run-on-project-docs')).toBeInTheDocument();
  expect(boundOn('studio')).toBeUndefined();
});

it('offers a folder or a clone on a project worker without projects', async () => {
  listed = [];
  arriveOn(TEAM);
  expect(await screen.findByTestId('run-on-clone')).toBeInTheDocument();
  expect(screen.getByTestId('run-on-add-folder')).toBeInTheDocument();
  expect(screen.queryByTestId('run-on-confirm')).toBeNull();
});

/** What says that `EMPTY` is the draft's project: the worker's own set-up, or two copies of one shared project. */
const KNOWN_BY = {
  binding: (workerId: string) =>
    confirmWorkerBinding({ originWorkerId: 'local', originProjectId: 'p1', workerId }, EMPTY.id),
  'shared project': (workerId: string) => {
    const account = { profile: { id: 'sam' }, signal: new AbortController().signal } as Account;
    const shared = { id: 'proj-1', membershipId: 'mem-1' };
    bindLocalProject(account, shared, 'p1', 'local');
    bindLocalProject(account, shared, EMPTY.id, workerId);
    useCloudAccount.setState({ account });
  },
};

it.each([
  { worker: TEAM, by: 'binding' },
  { worker: STUDIO, by: 'shared project' },
] as const)('fills the project on $worker.label that has no folder yet, known by its $by', async ({ worker, by }) => {
  listed = [DOCS, EMPTY];
  KNOWN_BY[by](worker.id);
  arriveOn(worker);
  await press('run-on-clone');
  await waitFor(() => expect(screen.getByTestId('run-on-clone-url')).not.toHaveValue(''));
  clone = { id: 'c', url: '', folder: '', status: 'done', projectId: EMPTY.id };
  setFolder('/srv/home/sam/storefront');
  await press('run-on-clone-start');
  await waitFor(() => expect(boundOn(worker.id)).toBe(EMPTY.id));
  expect(changes.map(([request, { projectId }]) => [request, projectId])).toEqual([
    ['POST /api/projects/clones', EMPTY.id],
  ]);
  expect(await screen.findByTestId('run-on-accept-checkout')).toBeInTheDocument();
});

it('puts a picked folder into the project that has none', async () => {
  listed = [DOCS, EMPTY];
  KNOWN_BY.binding(TEAM.id);
  arriveOn(TEAM);
  await press('run-on-add-folder');
  act(() => useDirectoryPicker.getState().resolve(ADDED.path));
  await waitFor(() => expect(changes).toEqual([['PUT /api/projects/joined/folders', { folders: [ADDED.path] }]]));
  expect(await screen.findByTestId('run-on-accept-checkout')).toBeInTheDocument();
});
