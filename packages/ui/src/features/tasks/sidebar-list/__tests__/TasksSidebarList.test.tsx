import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { Todo } from '@/lib/api/todos';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SidebarProvider } from '@/components/ui/sidebar';
import { useTasksModal } from '../../use-tasks-modal';
import { useTodosStore } from '../../use-todos-store';
import { NO_FILTERS } from '../../todos-filters';
import { createMockCloudApi, jamesMember, ownerProject, sampleIssue } from '../../../cloud-team/__tests__/fixtures';

vi.mock('@/lib/api/todos', () => ({
  listTodos: vi.fn(),
  createTodo: vi.fn(),
  updateTodo: vi.fn(),
  moveTodo: vi.fn(),
  uploadAttachment: vi.fn(),
}));

const shared = vi.hoisted(() => ({ work: null as object | null, bound: null as string | null }));
vi.mock('../../../cloud/workspace', async (original) => ({
  ...(await original<typeof import('../../../cloud/workspace')>()),
  useSharedWork: () => shared.work,
  boundProject: () => shared.bound,
  refreshCloud: vi.fn(),
}));

vi.mock('@/features/sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 31415 }));

let mockProjects: { id: string; name: string }[] = [
  { id: 'proj-1', name: 'Mainframe' },
  { id: 'proj-2', name: 'Sidecar' },
];
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({
    projects: mockProjects,
    loading: false,
    reloadProjects: vi.fn(),
    removeProjectFromList: vi.fn(),
  }),
}));
vi.mock('@/features/sessions/use-active-identity', () => ({
  useActiveIdentity: () => ({ projectId: null }),
}));

const startTodoSession = vi.fn();
vi.mock('../../use-start-todo-session', () => ({
  useStartTodoSession: () => startTodoSession,
}));

const { TasksSidebarList } = await import('../TasksSidebarList');
const todosApi = await import('@/lib/api/todos');

function makeTodo(over: Partial<Todo> & { id: string; number: number }): Todo {
  return {
    project_id: 'proj-1',
    title: 'Default title',
    body: '',
    status: 'open',
    type: 'feature',
    priority: 'medium',
    labels: [],
    assignees: [],
    milestone: null,
    dependencies: [],
    order_index: 0,
    created_at: '2026-06-01T00:00:00.000Z',
    updated_at: '2026-06-01T00:00:00.000Z',
    ...over,
  };
}

function Wrapper({ children }: { children: ReactNode }) {
  return (
    <SidebarProvider>
      <TooltipProvider>{children}</TooltipProvider>
    </SidebarProvider>
  );
}
const render_ = () => render(<TasksSidebarList />, { wrapper: Wrapper });

beforeEach(() => {
  vi.clearAllMocks();
  mockProjects = [
    { id: 'proj-1', name: 'Mainframe' },
    { id: 'proj-2', name: 'Sidecar' },
  ];
  vi.mocked(todosApi.listTodos).mockResolvedValue([]);
  useTasksModal.setState({ quickOpen: false, edit: null, shared: null });
  useTodosStore.setState({ entries: {}, filters: NO_FILTERS });
  shared.work = null;
  shared.bound = null;
});

describe('TasksSidebarList — several projects', () => {
  it('loads every project, whatever the sidebar shows, and merges their rows with avatars', async () => {
    vi.mocked(todosApi.listTodos).mockImplementation((_port, projectId) =>
      Promise.resolve([
        makeTodo({ id: `t-${projectId}`, number: projectId === 'proj-1' ? 1 : 2, project_id: projectId }),
      ]),
    );
    render_();

    await screen.findByTestId('tasks-sidebar-row-1');
    expect(todosApi.listTodos).toHaveBeenCalledWith(31415, 'proj-1');
    expect(todosApi.listTodos).toHaveBeenCalledWith(31415, 'proj-2');
    expect(screen.getByTestId('tasks-sidebar-row-2')).toBeInTheDocument();
    expect(screen.getByTestId('tasks-sidebar-row-project-1')).toBeInTheDocument();
    expect(screen.getByTestId('tasks-sidebar-row-project-2')).toBeInTheDocument();
  });

  it('"New task" opens the create form, defaulted to the first project', () => {
    render_();
    fireEvent.click(screen.getByTestId('tasks-sidebar-new'));
    expect(useTasksModal.getState().edit).toEqual({ projectId: 'proj-1', todoId: null });
  });
});

describe('TasksSidebarList — a sole project', () => {
  beforeEach(() => {
    mockProjects = [{ id: 'proj-1', name: 'Mainframe' }];
  });

  it('loads only that project and groups rows, with Done collapsed and no avatars', async () => {
    vi.mocked(todosApi.listTodos).mockResolvedValue([
      makeTodo({ id: 't-1', number: 1, status: 'open' }),
      makeTodo({ id: 't-2', number: 2, status: 'in_progress' }),
      makeTodo({ id: 't-3', number: 3, status: 'done' }),
    ]);
    render_();

    await screen.findByTestId('tasks-sidebar-row-1');
    expect(todosApi.listTodos).toHaveBeenCalledExactlyOnceWith(31415, 'proj-1');
    expect(screen.queryByTestId('tasks-sidebar-row-project-1')).toBeNull();
    expect(screen.getByTestId('tasks-sidebar-row-2')).toBeInTheDocument();
    expect(screen.queryByTestId('tasks-sidebar-row-3')).toBeNull();
    expect(screen.getByTestId('tasks-sidebar-group-toggle-Done')).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(screen.getByTestId('tasks-sidebar-group-toggle-Done'));
    expect(screen.getByTestId('tasks-sidebar-row-3')).toBeInTheDocument();
  });

  it('says a failed load failed, never that there are no tasks, and Retry reads them again', async () => {
    vi.mocked(todosApi.listTodos)
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue([makeTodo({ id: 't-1', number: 1 })]);
    render_();

    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load tasks');
    fireEvent.click(screen.getByTestId('tasks-sidebar-retry'));
    expect(await screen.findByTestId('tasks-sidebar-row-1')).toBeInTheDocument();
  });

  it('a row opens the edit modal and its Start action starts a session, both in the row’s project', async () => {
    vi.mocked(todosApi.listTodos).mockResolvedValue([makeTodo({ id: 't-1', number: 1, status: 'open' })]);
    render_();

    await screen.findByTestId('tasks-sidebar-row-1');
    fireEvent.click(screen.getByTestId('tasks-sidebar-row-1'));
    expect(useTasksModal.getState().edit).toEqual({ projectId: 'proj-1', todoId: 't-1' });

    fireEvent.click(screen.getByTestId('tasks-sidebar-start-1'));
    expect(startTodoSession).toHaveBeenCalledWith('t-1', 'proj-1');
  });
});

/** The rows on screen, top to bottom, as `id:status`. */
const layout = () =>
  screen
    .queryAllByTestId(/^tasks-sidebar-cycle-/)
    .map((dot) => `${dot.dataset.testid!.slice(20)}:${dot.getAttribute('aria-label')!.slice(8).split('.')[0]}`);

describe('TasksSidebarList — clicks on a status dot', () => {
  let daemon: Todo[];
  const dot = () => screen.getByTestId('tasks-sidebar-cycle-2');
  beforeEach(async () => {
    daemon = [makeTodo({ id: 't-1', number: 1 }), makeTodo({ id: 't-2', number: 2 })];
    mockProjects = [{ id: 'proj-1', name: 'Mainframe' }];
    vi.mocked(todosApi.listTodos).mockImplementation(async () => daemon);
    vi.mocked(todosApi.moveTodo).mockImplementation(async (_port, id, status) => {
      daemon = daemon.map((todo) => (todo.id === id ? { ...todo, status } : todo));
      return daemon.find((todo) => todo.id === id)!;
    });
    render_();
    await screen.findByTestId('tasks-sidebar-row-2');
  });

  it('keeps the clicked task under the pointer, and moves it once the pointer leaves', async () => {
    fireEvent.click(dot(), { detail: 1 });
    await waitFor(() => expect(layout()).toEqual(['2:In progress', '1:Open']));
    expect(screen.queryByTestId('tasks-sidebar-group-In progress')).toBeNull();
    fireEvent.click(dot(), { detail: 1 });
    await waitFor(() => expect(layout()).toEqual(['2:Done', '1:Open']));

    fireEvent.mouseLeave(screen.getByTestId('tasks-sidebar-groups'));
    expect(layout()).toEqual(['1:Open']);
    expect(screen.getByTestId('tasks-sidebar-group-Done')).toBeInTheDocument();
  });

  it('counts a double click as one, and does not open the task', async () => {
    fireEvent.click(dot(), { detail: 1 });
    fireEvent.click(dot(), { detail: 2 });
    await waitFor(() => expect(layout()).toEqual(['2:In progress', '1:Open']));
    fireEvent.click(dot(), { detail: 3 });
    expect(todosApi.moveTodo).toHaveBeenCalledOnce();
    expect(useTasksModal.getState().edit).toBeNull();
  });

  it('moves the task at once for the keyboard, which has no pointer to leave the list', async () => {
    fireEvent.click(dot(), { detail: 0 });
    expect(await screen.findByTestId('tasks-sidebar-group-In progress')).toBeInTheDocument();
  });
});

const updateIssue = vi.fn();
function loadSharedProject() {
  const signal = new AbortController().signal;
  const account = { api: createMockCloudApi({ updateIssue }), profile: jamesMember, signal, transport: vi.fn() };
  shared.work = { account, failed: false, snapshot: { projects: [ownerProject], issues: [sampleIssue] } };
  shared.bound = 'proj-2';
  vi.mocked(todosApi.listTodos).mockImplementation(async (_port, projectId) =>
    projectId === 'proj-1' ? [makeTodo({ id: 't-1', number: 1 })] : [],
  );
}

describe('TasksSidebarList — with a shared project', () => {
  beforeEach(loadSharedProject);
  const filter = (over: object) => useTodosStore.setState({ filters: { ...NO_FILTERS, ...over } });

  it('lists shared tasks too: one opens for the team, and its dot moves it there', async () => {
    render_();
    await screen.findByTestId('tasks-sidebar-row-1');
    const row = screen.getByTestId('tasks-sidebar-row-shared-iss-1');
    expect(row).toHaveTextContent(sampleIssue.title);
    fireEvent.click(row);
    expect(useTasksModal.getState().shared).toMatchObject({ task: { issue: sampleIssue } });

    fireEvent.click(screen.getByTestId('tasks-sidebar-cycle-shared-iss-1'));
    expect(updateIssue).toHaveBeenCalledWith(ownerProject.id, 'iss-1', { status: 'in_progress', revision: 2 });
  });

  it('keeps a shared task in its place after a click, though the team’s newest change comes first', async () => {
    const second = { ...sampleIssue, id: 'iss-2', updatedAt: '2020-01-01T00:00:00.000Z' };
    const show = (...issues: object[]) => {
      shared.work = { ...shared.work, snapshot: { projects: [ownerProject], issues } };
    };
    show(sampleIssue, second);
    const { rerender } = render_();
    await screen.findByTestId('tasks-sidebar-row-1');
    const before = layout().map((row) => row.split(':')[0]);
    fireEvent.click(screen.getByTestId('tasks-sidebar-cycle-shared-iss-2'), { detail: 1 });
    show(sampleIssue, { ...second, status: 'in_progress', updatedAt: '2099-01-01T00:00:00.000Z' });
    rerender(<TasksSidebarList />);
    expect(layout()).toContain('shared-iss-2:In progress');
    expect(layout().map((row) => row.split(':')[0])).toEqual(before);
  });

  it.each([
    [{ projects: ['proj-1'] }, ['tasks-sidebar-row-1']],
    [{ projects: ['proj-2'] }, ['tasks-sidebar-row-shared-iss-1']],
    [{ search: 'launch' }, ['tasks-sidebar-row-shared-iss-1']],
    [{ search: 'nowhere' }, []],
  ])('follows the board’s filter %o', async (over, ids) => {
    filter(over);
    render_();
    await waitFor(() => expect(useTodosStore.getState().entries).not.toEqual({}));
    await waitFor(() =>
      expect(screen.queryAllByTestId(/^tasks-sidebar-row-(\d|shared)/).map((r) => r.dataset.testid)).toEqual(ids),
    );
    if (!ids.length) expect(await screen.findByText('No tasks match.')).toBeVisible();
  });

  it('"New task" starts in the filtered project, with the team’s form when that one is shared', () => {
    filter({ projects: ['proj-2'] });
    const { unmount } = render_();
    fireEvent.click(screen.getByTestId('tasks-sidebar-new'));
    expect(useTasksModal.getState()).toMatchObject({ edit: null, shared: { newIn: ownerProject } });
    unmount();

    shared.bound = 'proj-1';
    useTasksModal.setState({ shared: null });
    render_();
    fireEvent.click(screen.getByTestId('tasks-sidebar-new'));
    expect(useTasksModal.getState()).toMatchObject({ edit: { projectId: 'proj-2', todoId: null }, shared: null });
  });
});
