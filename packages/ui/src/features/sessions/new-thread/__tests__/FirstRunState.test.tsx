/** The zero-projects hero, next to another reader of the same real project list. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';

const { api, selectProject } = vi.hoisted(() => ({
  api: { getProjects: vi.fn(), createNamedProject: vi.fn() },
  selectProject: vi.fn(),
}));
const { open, list, navigate } = vi.hoisted(() => ({ open: vi.fn(), list: vi.fn(), navigate: vi.fn(() => true) }));
vi.mock('@/lib/api/project-bots', () => ({ projectBots: { open, list } }));
vi.mock('@/lib/session-nav', () => ({ openSessionById: navigate }));
vi.mock('@/lib/api/projects', () => api);
vi.mock('@/features/side-chat/side-chat-scope', () => ({ useSideAwareThreadId: () => null }));
vi.mock('../use-select-draft-project', () => ({ useSelectDraftProject: () => selectProject }));

import { CreateProjectOnOpen } from '@/features/projects/CreateProjectOnOpen';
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

beforeAll(async () => void (await CreateProjectOnOpen.load()));

beforeEach(() => {
  vi.stubEnv('VITE_MAINFRAME_CLOUD_URL', 'https://cloud.example.com');
  vi.resetAllMocks();
  resetProjectsStore();
  api.getProjects.mockResolvedValue([]);
});

const ATLAS = { id: 'p1', name: 'atlas' };

it('starts without a project and explains where the agent works', async () => {
  await show();
  expect(screen.getByText('No project: the agent works without a repository')).toBeVisible();
  expect(selectProject).toHaveBeenCalledExactlyOnceWith(null);
});

it('lets someone with an invitation link join, after a sign-in', async () => {
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Join with a link…' }));
  expect(screen.getByRole('dialog', { name: 'Sign in to Mainframe Cloud' })).toBeVisible();
});

it('opens the project coordinator after creating a project by name alone', async () => {
  await show();
  api.createNamedProject.mockResolvedValue(ATLAS);
  api.getProjects.mockResolvedValue([ATLAS]);
  list.mockResolvedValue({ bots: [{ id: 'home', coordinator: true, adapterId: 'codex' }] });
  open.mockResolvedValue({ id: 'atlas-home' });
  fireEvent.click(screen.getByRole('button', { name: 'Create project…' }));
  expect(screen.getByRole('button', { name: 'Create' })).toHaveAttribute('aria-disabled', 'true');
  fireEvent.change(screen.getByLabelText('Project name'), { target: { value: ' atlas ' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create' })));
  expect(api.createNamedProject).toHaveBeenCalledExactlyOnceWith(31415, 'atlas', [], expect.any(String));
  expect(screen.getByTestId('sidebar')).toHaveTextContent('atlas');
  expect(navigate).toHaveBeenCalledExactlyOnceWith('atlas-home', expect.any(Function));
});
