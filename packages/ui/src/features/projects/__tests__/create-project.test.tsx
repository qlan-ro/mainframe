/** Every sidebar "Create project" opens the one name-first dialog, which never outlives the worker it was opened on. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type { Project } from '@qlan-ro/mainframe-types';
import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { createNamedProject, getProjects } from '@/lib/api/projects';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDirectoryPicker } from '@/features/files/use-directory-picker';
import { useProjectsStore } from '@/store/projects';
import type { TagRegistry } from '@/features/sessions/tags/use-tag-registry';

const openHome = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/projects', () => ({ createNamedProject: vi.fn(), getProjects: vi.fn() }));
vi.mock('../bot-directory', () => ({ useOpenBot: () => openHome, useDirectoryEntries: () => new Map() }));
let archivedThreadIds: string[] = [];
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({}),
  useAuiState: (select: (s: unknown) => unknown) => select({ threads: { threadItems: [], archivedThreadIds } }),
}));

import { CreateProjectOnOpen } from '../CreateProjectOnOpen';
import { readPlacement, usePlacement } from '../placement/placement-store';
import { SessionsSection } from '@/features/sessions/SessionsSection';

const northwind: Project = { id: 'nw', name: 'Northwind', path: '/nw', createdAt: '', lastOpenedAt: '' };
const local = getActiveDaemon();

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

function show(projects: Project[]) {
  useProjectsStore.setState({ projects, listed: true, loading: false });
  render(
    <DaemonPortProvider port={42000}>
      <TooltipProvider>
        <SidebarProvider>
          <SessionsSection
            projects={projects}
            bots={new Map()}
            groups={[]}
            tags={{ names: [], synthetic: [], registry: {} as TagRegistry }}
          />
        </SidebarProvider>
      </TooltipProvider>
    </DaemonPortProvider>,
  );
}

async function createNorthwind() {
  fireEvent.change(screen.getByTestId('project-name'), { target: { value: 'Northwind' } });
  fireEvent.click(screen.getByTestId('project-create'));
  await waitFor(() => expect(createNamedProject).toHaveBeenCalledWith(42000, 'Northwind', [], expect.any(String)));
}

beforeAll(async () => void (await CreateProjectOnOpen.load()));

beforeEach(() => {
  archivedThreadIds = [];
  vi.stubEnv('VITE_MAINFRAME_CLOUD_URL', 'https://cloud.example.com');
  vi.mocked(getProjects).mockResolvedValue([northwind]);
});
afterEach(() => {
  act(() => setActiveDaemon(local));
  vi.clearAllMocks();
});

it('offers one way to create the first project', () => {
  show([]);
  for (const id of ['sidebar-view', 'project-add']) expect(screen.queryByTestId(id)).toBeNull();
  fireEvent.click(screen.getByTestId('project-create-first'));
  expect(screen.getByRole('dialog', { name: 'Create project' })).toBeInTheDocument();
});

it('creates from the "+" in the name-first dialog, without asking for a folder', async () => {
  const pick = vi.fn();
  useDirectoryPicker.setState({ pickDirectory: pick } as never);
  vi.mocked(createNamedProject).mockResolvedValue(northwind);
  show([northwind]);
  expect(screen.queryByTestId('project-create-first')).toBeNull();

  fireEvent.click(screen.getByTestId('project-add'));
  await createNorthwind();

  await waitFor(() => expect(openHome).toHaveBeenCalledExactlyOnceWith('nw'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(pick).not.toHaveBeenCalled();
});

it.each([
  ['a paired server, where the coordinator then starts too', 'studio-server', 'studio-server'],
  ['a shared project worker, which never holds a private coordinator', 'workspace:w', undefined],
])('creates on %s', async (_, workerId, coordinator) => {
  localStorage.clear();
  usePlacement.setState(readPlacement(), true);
  act(() => setActiveDaemon({ ...local, id: workerId }));
  vi.mocked(createNamedProject).mockResolvedValue(northwind);
  show([northwind]);
  fireEvent.click(screen.getByTestId('project-add'));
  await createNorthwind();
  await waitFor(() => expect(openHome).toHaveBeenCalledExactlyOnceWith('nw'));
  expect(usePlacement.getState().coordinators[JSON.stringify([workerId, 'nw'])]).toBe(coordinator);
});

it('closes, and opens nothing, when the worker changes while a project is being created', async () => {
  const slow = deferred<Project>();
  vi.mocked(createNamedProject).mockReturnValue(slow.promise);
  show([northwind]);
  fireEvent.click(screen.getByTestId('project-add'));
  await createNorthwind();

  act(() => setActiveDaemon({ ...local, id: 'studio-server' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  await act(async () => slow.resolve(northwind));
  expect(openHome).not.toHaveBeenCalled();
});

it('hands over to joining for someone who has a link instead', () => {
  show([northwind]);
  fireEvent.click(screen.getByTestId('project-add'));
  fireEvent.click(screen.getByRole('button', { name: 'Join with a link…' }));
  expect(screen.getAllByRole('dialog')).toEqual([screen.getByRole('dialog', { name: 'Sign in to Mainframe Cloud' })]);
});

it('stays open when the same worker only refreshes its token', () => {
  show([northwind]);
  fireEvent.click(screen.getByTestId('project-add'));
  act(() => setActiveDaemon({ ...local, token: 'repaired' }));
  expect(screen.getByRole('dialog', { name: 'Create project' })).toBeInTheDocument();
});

it.each([
  ['names an unnamed project after the folder picked first', '', 'website'],
  ['keeps the name the person typed', 'Northwind', 'Northwind'],
])('%s', async (_, typed, name) => {
  const picks = ['/Users/james/Work/website', '/Users/james/Work/print'];
  useDirectoryPicker.setState({ pickDirectory: async () => picks.shift() ?? null } as never);
  show([northwind]);
  fireEvent.click(screen.getByTestId('project-add'));
  fireEvent.change(screen.getByTestId('project-name'), { target: { value: typed } });
  fireEvent.click(screen.getByTestId('project-folder-add'));
  expect(await screen.findByText('website')).toBeVisible();
  expect(screen.getByText('/Users/james/Work')).toBeVisible();
  expect(screen.getByTestId('project-name')).toHaveValue(name);
  fireEvent.click(screen.getByTestId('project-folder-add'));
  expect(await screen.findByText('print')).toBeVisible();
  expect(screen.getByTestId('project-name')).toHaveValue(name);
});

it('keeps what was typed on an Escape meant for the folder picker over it', () => {
  show([]);
  fireEvent.click(screen.getByTestId('project-create-first'));
  const name = screen.getByTestId('project-name');
  fireEvent.change(name, { target: { value: 'Northwind' } });
  act(() => useDirectoryPicker.setState({ pending: { mode: 'directory' } }));
  fireEvent.keyDown(name, { key: 'Escape' });
  expect(screen.getByTestId('project-name')).toHaveValue('Northwind');
  act(() => useDirectoryPicker.setState({ pending: null }));
  fireEvent.keyDown(name, { key: 'Escape' });
  expect(screen.queryByTestId('project-name')).toBeNull();
});

it('asks to update a paired worker that is too old to create a project by name', async () => {
  act(() => setActiveDaemon({ ...local, id: 'studio-server', label: 'Studio' }));
  const refusal = 'The worker rejected this request (HTTP 405).';
  vi.mocked(createNamedProject).mockRejectedValue(new ApiRequestError(refusal, [], 405));
  show([northwind]);
  fireEvent.click(screen.getByTestId('project-add'));
  await createNorthwind();
  expect(await screen.findByText('Update Mainframe on Studio to make this change.')).toBeInTheDocument();
  expect(screen.queryByText(refusal)).toBeNull();
});

it('keeps View available with only archived sessions and no projects', () => {
  archivedThreadIds = ['old'];
  show([]);
  fireEvent.click(screen.getByTestId('sidebar-view'));
  expect(screen.getByRole('button', { name: 'Archived sessions' })).toBeEnabled();
  expect(screen.queryByTestId('project-add')).toBeNull();
});

it('opens one project after losing the first response and retrying', async () => {
  const created = new Set<string>();
  let offline = true;
  vi.mocked(createNamedProject).mockImplementation(async (_port, _name, _folders, id) => {
    created.add(id ?? crypto.randomUUID());
    if (offline) throw new Error('Offline');
    return northwind;
  });
  show([]);
  fireEvent.click(screen.getByTestId('project-create-first'));
  await createNorthwind();
  await screen.findByText('Offline');
  offline = false;
  fireEvent.click(screen.getByTestId('project-create'));
  await waitFor(() => expect(openHome).toHaveBeenCalledWith('nw'));
  expect(created.size).toBe(1);
});
