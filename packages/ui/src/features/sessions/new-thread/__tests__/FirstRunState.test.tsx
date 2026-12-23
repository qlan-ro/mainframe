/** The zero-projects hero, next to another reader of the same real project list. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const { api, pickDirectory, selectProject, toast } = vi.hoisted(() => ({
  api: { getProjects: vi.fn(), createProject: vi.fn(), createNamedProject: vi.fn() },
  pickDirectory: vi.fn(),
  selectProject: vi.fn(),
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));
const { open, list, navigate } = vi.hoisted(() => ({ open: vi.fn(), list: vi.fn(), navigate: vi.fn(() => true) }));
vi.mock('@/lib/api/project-bots', () => ({ projectBots: { open, list } }));
vi.mock('@/lib/session-nav', () => ({ openSessionById: navigate }));
vi.mock('@/lib/api/projects', () => api);
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
vi.mock('@/features/files/use-directory-picker', () => ({
  useDirectoryPicker: (select: (s: unknown) => unknown) => select({ pickDirectory }),
}));
vi.mock('../use-select-draft-project', () => ({ useSelectDraftProject: () => selectProject }));

import { resetProjectsStore } from '@/store/projects';
import { DaemonPortProvider } from '../../runtime/daemon-port-context';
import { useProjects } from '../../use-projects';
import { FirstRunState } from '../FirstRunState';

function Sidebar() {
  return <div data-testid="sidebar">{useProjects().projects.map((project) => project.name)}</div>;
}
async function show() {
  render(
    <DaemonPortProvider port={31415}>
      <FirstRunState />
      <Sidebar />
    </DaemonPortProvider>,
  );
  await act(async () => {});
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  resetProjectsStore();
  api.getProjects.mockResolvedValue([]);
});

const ATLAS = { id: 'p1', name: 'atlas' };

it.each<[string, string | null, () => unknown, string, unknown[][]]>([
  [
    'adds the folder picked, for every reader of the list, and starts a session in it',
    '/r/atlas',
    async () => ({ project: ATLAS, alreadyExists: false }),
    'atlas',
    [['success', 'Project added', { description: '/r/atlas' }]],
  ],
  [
    'says a folder is a project already',
    '/r/atlas',
    async () => ({ project: ATLAS, alreadyExists: true }),
    'atlas',
    [['info', 'Project already added', { description: '/r/atlas' }]],
  ],
  [
    'says why a folder could not be added',
    'atlas',
    () => Promise.reject(new Error('path must be absolute')),
    '',
    [['error', 'Failed to add project', { description: 'path must be absolute' }]],
  ],
  ['does nothing when no folder is picked', null, () => undefined, '', []],
])('%s', async (_what, path, create, listed, toasts) => {
  await show();
  expect(screen.getByTestId('sidebar').textContent).toBe('');
  pickDirectory.mockResolvedValue(path);
  api.createProject.mockImplementation(create);
  api.getProjects.mockResolvedValue([ATLAS]);

  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Open an existing folder' })));

  expect(pickDirectory).toHaveBeenCalledExactlyOnceWith({ mode: 'directory' });
  expect(api.createProject.mock.calls).toEqual(path == null ? [] : [[31415, path, undefined]]);
  expect(screen.getByTestId('sidebar').textContent).toBe(listed);
  const said = Object.entries(toast).flatMap(([kind, say]) => say.mock.calls.map((call: unknown[]) => [kind, ...call]));
  expect(said).toEqual(toasts);
  expect(selectProject.mock.calls).toEqual(listed ? [[ATLAS.id]] : []);
});

it('welcomes, and starts without a project', async () => {
  await show();
  expect(screen.getByRole('heading')).toHaveTextContent('Welcome to Mainframe');
  fireEvent.click(screen.getByRole('button', { name: 'Start with no project' }));
  expect(selectProject).toHaveBeenCalledExactlyOnceWith(null);
});

it('opens the project coordinator after creating a project by name alone', async () => {
  await show();
  api.createNamedProject.mockResolvedValue(ATLAS);
  api.getProjects.mockResolvedValue([ATLAS]);
  list.mockResolvedValue({ bots: [{ id: 'home', coordinator: true, adapterId: 'codex' }] });
  open.mockResolvedValue({ id: 'atlas-home' });
  fireEvent.click(screen.getByRole('button', { name: 'Add project…' }));
  expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Project name'), { target: { value: ' atlas ' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create' })));
  expect(api.createNamedProject).toHaveBeenCalledExactlyOnceWith(31415, 'atlas', []);
  expect(pickDirectory).not.toHaveBeenCalled();
  expect(screen.getByTestId('sidebar')).toHaveTextContent('atlas');
  expect(navigate).toHaveBeenCalledExactlyOnceWith('atlas-home');
});
