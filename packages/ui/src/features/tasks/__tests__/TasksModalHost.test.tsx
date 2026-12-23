import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';

const { PROJECTS, RELOAD_PROJECTS } = vi.hoisted(() => ({
  PROJECTS: [
    { id: 'proj-1', name: 'Mainframe', path: '/repos/mainframe' },
    { id: 'proj-2', name: 'Sidecar', path: '/repos/sidecar' },
  ],
  RELOAD_PROJECTS: vi.fn(),
}));

// jsdom reports non-Mac, so pin macOS to keep the ⌘⇧T press meaningful.
vi.mock('@/features/shortcuts/platform', () => ({ isMacPlatform: () => true }));

vi.mock('@/lib/api/todos', () => ({
  listTodos: vi.fn(),
  createTodo: vi.fn(),
  updateTodo: vi.fn(),
  moveTodo: vi.fn(),
  deleteTodo: vi.fn(),
  uploadAttachment: vi.fn(),
}));

vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({
    projects: PROJECTS,
    loading: false,
    reloadProjects: RELOAD_PROJECTS,
    removeProjectFromList: vi.fn(),
  }),
}));

vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: vi.fn() }));
vi.mock('../use-start-todo-session', () => ({ useStartTodoSession: () => vi.fn() }));

import { TasksModalHost } from '../TasksModalHost';
import { useShortcutDispatcher } from '@/features/shortcuts/use-shortcut-dispatcher';
import { useTasksModal } from '../use-tasks-modal';
import { useTodosStore } from '../use-todos-store';
import { useUiPrefs } from '@/store/ui-prefs';
import { NO_FILTERS } from '../todos-filters';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import * as todosApi from '@/lib/api/todos';

const PORT = 31415;

function identity(projectId: string | undefined): ReturnType<typeof useActiveIdentity> {
  return { projectName: 'Mainframe', projectId, isWorktree: false, noProject: false };
}

function pressQuickAdd() {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', key: 'T', metaKey: true, shiftKey: true }));
  });
}

function Harness() {
  useShortcutDispatcher();
  return <TasksModalHost port={PORT} />;
}

const setFilter = (projects: string[]) => act(() => useTodosStore.setState({ filters: { ...NO_FILTERS, projects } }));
const showPage = (sidebarView: 'tasks' | 'chats') => act(() => useUiPrefs.setState({ sidebarView }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(todosApi.listTodos).mockResolvedValue([]);
  vi.mocked(useActiveIdentity).mockReturnValue(identity('proj-1'));
  // The filter is persisted, so a leftover id would decide the seed.
  localStorage.clear();
  act(() => {
    useTasksModal.setState({ quickOpen: false });
    useTodosStore.setState({ entries: {}, filters: NO_FILTERS });
    useUiPrefs.setState({ sidebarView: 'tasks' });
  });
});

describe('TasksModalHost — quick-add', () => {
  it('stays idle while closed, then ⌘⇧T opens on the active session project and reloads projects', async () => {
    render(<Harness />);
    expect(screen.queryByTestId('tasks-quick-dialog')).toBeNull();
    expect(todosApi.listTodos).not.toHaveBeenCalled();
    expect(RELOAD_PROJECTS).not.toHaveBeenCalled();

    pressQuickAdd();

    expect(await screen.findByTestId('tasks-quick-project')).toHaveTextContent('Mainframe');
    await waitFor(() => expect(todosApi.listTodos).toHaveBeenCalledWith(PORT, 'proj-1'));
    expect(RELOAD_PROJECTS).toHaveBeenCalled();
  });

  it('scopes to the project the Tasks page shows and re-seeds from it on each open', async () => {
    setFilter(['proj-2']);
    render(<Harness />);
    pressQuickAdd();
    expect(await screen.findByTestId('tasks-quick-project')).toHaveTextContent('Sidecar');
    await waitFor(() => expect(todosApi.listTodos).toHaveBeenCalledWith(PORT, 'proj-2'));

    act(() => useTasksModal.getState().closeQuick());
    setFilter(['proj-1']);
    pressQuickAdd();
    await waitFor(() => expect(screen.getByTestId('tasks-quick-project')).toHaveTextContent('Mainframe'));
  });

  it.each([
    ['the page shows several projects', 'tasks', ['proj-1', 'proj-2']],
    ['another page is open', 'chats', ['proj-2']],
  ] as const)('uses the session’s project when %s', async (_, view, filter) => {
    showPage(view);
    setFilter([...filter]);
    render(<Harness />);
    pressQuickAdd();
    expect(await screen.findByTestId('tasks-quick-project')).toHaveTextContent('Mainframe');
  });

  it('offers the pick list instead of a dead click when no project resolves', async () => {
    vi.mocked(useActiveIdentity).mockReturnValue(identity(undefined));
    render(<Harness />);
    pressQuickAdd();

    expect(await screen.findByTestId('tasks-quick-dialog')).toBeInTheDocument();
    expect(screen.getByTestId('tasks-quick-project-pick')).toBeInTheDocument();
    expect(screen.queryByTestId('tasks-quick-project')).toBeNull();
    expect(todosApi.listTodos).not.toHaveBeenCalled();
  });
});
